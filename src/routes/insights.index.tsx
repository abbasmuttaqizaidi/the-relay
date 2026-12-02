import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { zodValidator, fallback } from "@tanstack/zod-adapter";
import { z } from "zod";
import { useAuth } from "@clerk/tanstack-react-start";
import { useEffect, useState, useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  HelpCircle,
  Plus,
  Search,
  CheckCircle2,
  MessageSquare,
  Lightbulb,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  ThumbsUp,
  TrendingUp,
  User,
  Eye,
  BookOpen,
  SlidersHorizontal,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { getQuestions } from "../functions/getQuestions";
import { getKnowledgeInsights } from "../functions/getKnowledgeInsights";
import { getAdminInsights } from "../functions/getAdminInsights";
import { fetchOnboardingStatusForQuery } from "../lib/onboarding-query";
import {
  fetchOrReuseQueryCache,
  INSIGHT_CACHE_GC_TIME_MS,
  INSIGHT_CACHE_STALE_TIME_MS,
} from "../lib/insight-cache";
import { getCommunityProfile } from "../functions/communityProfile";
import { AskQuestionDialog } from "../components/insights/AskQuestionDialog";
import { ShareInsightDialog } from "../components/insights/ShareInsightDialog";
import { ShareModal } from "../components/insights/ShareModal";
import { AdminCreateQuestionDialog } from "../components/admin/AdminCreateQuestionDialog";
import { AdminCreateKnowledgeDialog } from "../components/admin/AdminCreateKnowledgeDialog";
import {
  AdminIncreaseViewsDialog,
  AdminIncreaseViewsTarget,
} from "../components/admin/AdminIncreaseViewsDialog";
import { CompanyLogo } from "../components/company-logo";
import { InsightsPublicAuthPromptModal } from "../components/insights/InsightsPublicAuthPromptModal";
import { CommunityContributorAuthModal } from "../components/insights/CommunityContributorAuthModal";
import { cn, getCompanyInitials } from "@/lib/utils";
import { createSeoMeta } from "@/lib/seo";
import {
  hasGlobalAuthPromptBeenShown,
  markGlobalAuthPromptShown,
  shouldSkipAuthPrompt,
  isUserLikelyAuthenticated,
} from "@/lib/discussion-session";
import {
  Question,
  KnowledgeInsight,
  Business,
} from "../types";

const insightsSearchSchema = z.object({
  tab: fallback(z.enum(["questions", "knowledge"]), "questions").default("questions"),
  filter: z.string().optional(),
});

export const Route = createFileRoute("/insights/")({
  validateSearch: zodValidator(insightsSearchSchema),
  loaderDeps: ({ search: { tab } }) => ({ tab }),
  loader: async ({
    context,
    deps,
  }): Promise<{ initialQuestions?: Question[]; initialKnowledge?: KnowledgeInsight[] }> => {
    const activeTab =
      (deps as { tab?: string } | undefined)?.tab === "knowledge"
        ? "knowledge"
        : "questions";
    if (activeTab === "knowledge") {
      try {
        const initialKnowledge = await fetchOrReuseQueryCache<KnowledgeInsight[]>(
          context?.queryClient,
          ["knowledge-list", "All", "", "newest"],
          async () =>
            ((await getKnowledgeInsights({ data: { limit: 100, sortBy: "newest" } })) as KnowledgeInsight[]) || [],
        );
        return { initialKnowledge };
      } catch {
        return { initialKnowledge: [] };
      }
    }

    try {
      const initialQuestions = await fetchOrReuseQueryCache<Question[]>(
        context?.queryClient,
        ["questions-list", "All", "", "newest"],
        async () => ((await getQuestions({ data: { sortBy: "newest" } })) as Question[]) || [],
      );
      return { initialQuestions };
    } catch {
      return { initialQuestions: [] };
    }
  },
  head: () => ({
    meta: createSeoMeta({
      title: "Questions & Peer Advisory — The Relay",
      description:
        "Real-time commercial deal structuring and bilateral guidance from verified enterprise operators.",
      canonicalPath: "/insights",
    }),
  }),
  component: InsightsIndexPage,
});

const TOPIC_FILTER_OPTIONS = [
  { label: "All Topics", value: "All" },
  { label: "Hiring & Talent", value: "Hiring" },
  { label: "Distribution & Channel", value: "Partnerships" },
  { label: "Sales & Pipeline", value: "Sales" },
  { label: "Operations & Logistics", value: "Operations" },
  { label: "Rev-Share & Finance", value: "Finance" },
  { label: "Compute & Tech", value: "Technology" },
  { label: "Product Strategy", value: "Product" },
  { label: "Marketing & Growth", value: "Marketing" },
  { label: "Compliance & Legal", value: "Legal" },
  { label: "Deal Structuring & Barter", value: "Building a System / Business" },
];

export function formatCompactNumber(num: number = 0): string {
  if (!num) return "0";
  if (num < 1000) return num.toString();
  if (num < 1000000) {
    const val = num / 1000;
    return `${parseFloat(val.toFixed(1))}k`;
  }
  const val = num / 1000000;
  return `${parseFloat(val.toFixed(1))}m`;
}

export function formatPublishedDate(dateStr?: string | Date | null): string {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    const day = d.getDate();
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sept",
      "Oct",
      "Nov",
      "Dec",
    ];
    const month = months[d.getMonth()] || "Sept";
    const year = d.getFullYear().toString().slice(-2);
    return `${day}-${month}-${year}`;
  } catch {
    return "";
  }
}

const getAdminToken = () => {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/relay_admin_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
};

const ITEMS_PER_PAGE = 6;

export function InsightsIndexPage() {
  const { isSignedIn, isLoaded, userId } = useAuth();
  const navigate = useNavigate();
  const searchParams = Route.useSearch();

  // Admin session state
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminBusinesses, setAdminBusinesses] = useState<any[]>([]);
  const [adminCreateQuestionOpen, setAdminCreateQuestionOpen] = useState(false);
  const [adminCreateKnowledgeOpen, setAdminCreateKnowledgeOpen] = useState(false);
  const [increaseViewsTarget, setIncreaseViewsTarget] = useState<AdminIncreaseViewsTarget | null>(null);

  // Tab state: "questions" or "knowledge"
  const [activeTab, setActiveTab] = useState<"questions" | "knowledge">(
    searchParams.tab || "questions",
  );

  // Public user discussion authentication prompt modal state
  const [publicAuthPromptOpen, setPublicAuthPromptOpen] = useState(false);
  const [contributorModalOpen, setContributorModalOpen] = useState(false);

  // Automatically prompt public users once per session to sign in so they can comment
  useEffect(() => {
    // Edge case guard: Wait until Clerk is fully loaded to avoid false prompt for logged-in users
    if (!isLoaded || isSignedIn) return;
    if (shouldSkipAuthPrompt({ isSignedIn })) return;

    const timer = setTimeout(() => {
      if (!isSignedIn && !shouldSkipAuthPrompt({ isSignedIn })) {
        setPublicAuthPromptOpen(true);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [isLoaded, isSignedIn]);

  // Guard: If authenticated, immediately close any auth prompt modal
  useEffect(() => {
    if (isSignedIn) {
      setPublicAuthPromptOpen(false);
      setContributorModalOpen(false);
    }
  }, [isSignedIn]);

  // Check if user returned from Google/Phone login initiated from the public prompt modal
  useEffect(() => {
    if (isLoaded && isSignedIn && typeof window !== "undefined") {
      const pendingContributor = sessionStorage.getItem("relay_pending_contributor_onboarding");
      if (pendingContributor) {
        sessionStorage.removeItem("relay_pending_contributor_onboarding");
        sessionStorage.removeItem("relay_auth_return_url");
        markGlobalAuthPromptShown();

        getCommunityProfile()
          .then((profile) => {
            if (profile?.name || profile?.handle) {
              toast.success(`Welcome back, ${profile.name}! You are ready to join discussions.`);
            } else {
              toast.success("Signed in successfully! You are ready to join discussions.");
            }
          })
          .catch(() => {
            toast.success("Signed in successfully!");
          });
      }
    }
  }, [isLoaded, isSignedIn]);

  const queryClient = useQueryClient();

  // Filters state
  const [selectedTopic, setSelectedTopic] = useState<string>("All");
  const [filterMode, setFilterMode] = useState<"all" | "my" | "saved">(() => {
    const f = searchParams.filter;
    if (f === "my" || f === "saved") return f;
    return "all";
  });
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [appliedSearch, setAppliedSearch] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);

  const hasActiveFilters =
    selectedTopic !== "All" ||
    Boolean(appliedSearch) ||
    Boolean(searchQuery) ||
    filterMode !== "all";

  const selectedTopicLabel = useMemo(
    () => TOPIC_FILTER_OPTIONS.find((t) => t.value === selectedTopic)?.label || "All Topics",
    [selectedTopic],
  );

  const handleResetAllFilters = () => {
    setSelectedTopic("All");
    setFilterMode("all");
    setSearchQuery("");
    setAppliedSearch("");
    setCurrentPage(1);
  };

  // Onboarding Status Query
  const { data: onboardingData } = useQuery({
    queryKey: ["onboarding-status", userId],
    queryFn: async () => await fetchOnboardingStatusForQuery(isSignedIn),
    enabled: Boolean(isLoaded && isSignedIn),
    staleTime: 1000 * 60 * 3,
  });
  const currentUserBusiness = (onboardingData?.business as Business) || null;

  // Strict role guard: if user is signed in but has not chosen role, locked to /get-started
  useEffect(() => {
    if (
      isLoaded &&
      isSignedIn &&
      onboardingData?.isAuthenticated &&
      (!onboardingData.hasChosenRole || !onboardingData.profile_type)
    ) {
      navigate({ to: "/get-started", replace: true });
    }
  }, [isLoaded, isSignedIn, onboardingData, navigate]);

  const preloadedCommunityProfile = onboardingData?.communityProfile;
  const { data: fetchedCommunityProfile } = useQuery({
    queryKey: ["community-profile", userId],
    queryFn: async () => {
      if (!isSignedIn) return null;
      return await getCommunityProfile();
    },
    enabled: Boolean(
      isLoaded &&
        isSignedIn &&
        onboardingData?.isAuthenticated &&
        onboardingData?.hasChosenRole &&
        !currentUserBusiness &&
        preloadedCommunityProfile === undefined,
    ),
    staleTime: 1000 * 60 * 2,
  });
  const communityProfile = preloadedCommunityProfile !== undefined ? preloadedCommunityProfile : fetchedCommunityProfile;

  const isCommunityMember =
    !isAdmin &&
    Boolean(isSignedIn) &&
    (communityProfile?.profile_type === "community_member" ||
      communityProfile?.profile_type === "associate" ||
      onboardingData?.profile_type === "community_member" ||
      onboardingData?.profile_type === "associate" ||
      (Boolean(onboardingData) && !currentUserBusiness));

  const isDefaultQuestionsView =
    selectedTopic === "All" && !appliedSearch.trim();
  const isDefaultKnowledgeView =
    selectedTopic === "All" && !appliedSearch.trim();

  const loaderData = Route.useLoaderData() as
    | { initialQuestions?: Question[]; initialKnowledge?: KnowledgeInsight[] }
    | undefined;

  // Filtered Questions Query (only active when Questions tab is selected)
  const {
    data: questions = [],
    isLoading: questionsLoading,
  } = useQuery<Question[]>({
    queryKey: ["questions-list", selectedTopic, appliedSearch, "newest"],
    queryFn: async () => {
      const filterData: any = { sortBy: "newest" };
      if (selectedTopic && selectedTopic !== "All") {
        filterData.topic = selectedTopic;
      }
      if (appliedSearch && appliedSearch.trim()) {
        filterData.search = appliedSearch.trim();
      }
      const data = await getQuestions({ data: filterData });
      return (data as Question[]) || [];
    },
    enabled: activeTab === "questions",
    initialData: isDefaultQuestionsView
      ? ((loaderData?.initialQuestions as Question[]) || undefined)
      : undefined,
    staleTime: INSIGHT_CACHE_STALE_TIME_MS,
    gcTime: INSIGHT_CACHE_GC_TIME_MS,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  // Filtered Knowledge Insights Query (only active when Knowledge tab is selected)
  const {
    data: knowledgeList = [],
    isLoading: knowledgeLoading,
  } = useQuery<KnowledgeInsight[]>({
    queryKey: ["knowledge-list", selectedTopic, appliedSearch, "newest"],
    queryFn: async () => {
      const filterData: any = { limit: 100, sortBy: "newest" };
      if (selectedTopic && selectedTopic !== "All") {
        filterData.topic = selectedTopic;
      }
      if (appliedSearch && appliedSearch.trim()) {
        filterData.search = appliedSearch.trim();
      }
      const data = await getKnowledgeInsights({ data: filterData });
      return (data as KnowledgeInsight[]) || [];
    },
    enabled: activeTab === "knowledge",
    initialData: isDefaultKnowledgeView
      ? ((loaderData?.initialKnowledge as KnowledgeInsight[]) || undefined)
      : undefined,
    staleTime: INSIGHT_CACHE_STALE_TIME_MS,
    gcTime: INSIGHT_CACHE_GC_TIME_MS,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

  const loading = activeTab === "questions" ? questionsLoading : knowledgeLoading;

  // Bookmarking state (stored in localStorage)
  const [savedItemIds, setSavedItemIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem("relay_saved_insights");
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Upvoting state (stored in localStorage)
  const [upvotedQuestionIds, setUpvotedQuestionIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem("relay_upvoted_questions");
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Dialog states
  const [askModalOpen, setAskModalOpen] = useState(false);
  const [shareInsightModalOpen, setShareInsightModalOpen] = useState(false);
  const [shareItem, setShareItem] = useState<{
    title: string;
    topic?: string;
    authorName?: string;
    urlPath: string;
    type: "insight" | "question";
  } | null>(null);

  // Check admin session on mount
  useEffect(() => {
    const token = getAdminToken();
    if (token) {
      getAdminInsights()
        .then((res) => {
          setIsAdmin(true);
          if (res?.businesses) {
            setAdminBusinesses(res.businesses);
          }
        })
        .catch(() => {
          setIsAdmin(false);
        });
    }
  }, []);

  // Sync activeTab from URL search params
  useEffect(() => {
    if (searchParams.tab && searchParams.tab !== activeTab) {
      setActiveTab(searchParams.tab);
      setCurrentPage(1);
    }
  }, [searchParams.tab]);

  // Sync filterMode from URL search params
  useEffect(() => {
    const f = searchParams.filter;
    if (f === "my" || f === "saved") {
      setFilterMode(f);
      setCurrentPage(1);
    } else if (!f && filterMode !== "all") {
      setFilterMode("all");
      setCurrentPage(1);
    }
  }, [searchParams.filter]);

  // Tab switcher helper
  const handleTabChange = (newTab: "questions" | "knowledge") => {
    setActiveTab(newTab);
    setCurrentPage(1);
    setFilterMode("all");
    setSelectedTopic("All");
    setSearchQuery("");
    setAppliedSearch("");
    navigate({
      to: "/insights",
      search: { tab: newTab },
      replace: true,
    });
  };

  // Trigger search handler: updates appliedSearch (triggering query)
  const handleTriggerSearch = (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : searchQuery).trim();
    setAppliedSearch(q);
    setSearchQuery(q);
    setCurrentPage(1);
  };

  // Handle search submission
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleTriggerSearch();
  };

  // Toggle bookmark / save
  const toggleBookmark = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSavedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        toast.info("Removed from saved items");
      } else {
        next.add(id);
        toast.success("Saved to your bookmarks");
      }
      try {
        localStorage.setItem("relay_saved_insights", JSON.stringify([...next]));
        window.dispatchEvent(new Event("relay:saved_insights"));
      } catch (_) {}
      return next;
    });
  };

  // Toggle upvote
  const toggleUpvote = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setUpvotedQuestionIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
        toast.success("Perspective upvoted");
      }
      try {
        localStorage.setItem("relay_upvoted_questions", JSON.stringify([...next]));
      } catch (_) {}
      return next;
    });
  };

  // Handle "+ Ask Question" click
  const handleAskClick = () => {
    if (isAdmin) {
      setAdminCreateQuestionOpen(true);
      return;
    }

    if (!isSignedIn) {
      toast.info("Please sign in to ask a question.");
      navigate({ to: "/login" });
      return;
    }

    if (isCommunityMember) {
      toast.info(
        "Community members can read insights and write comments, but cannot post insights. Upgrade to a Verified Business to publish.",
        {
          action: {
            label: "Upgrade",
            onClick: () => navigate({ to: "/onboarding" }),
          },
        }
      );
      return;
    }

    if (!currentUserBusiness) {
      toast.info("Please register your business profile before asking questions.");
      navigate({ to: "/onboarding" });
      return;
    }

    if (currentUserBusiness.status !== "approved") {
      toast.error(
        `Your business profile is currently "${currentUserBusiness.status}". Only approved businesses can ask questions on The Relay.`,
      );
      return;
    }

    navigate({ to: "/insights/ask" });
  };

  // Handle "+ Share Knowledge" click
  const handleShareKnowledgeClick = () => {
    if (isAdmin) {
      setAdminCreateKnowledgeOpen(true);
      return;
    }

    if (!isSignedIn) {
      toast.info("Please sign in to share knowledge.");
      navigate({ to: "/login" });
      return;
    }

    if (isCommunityMember) {
      toast.info(
        "Community members can read insights and write comments, but cannot post insights. Upgrade to a Verified Business to publish.",
        {
          action: {
            label: "Upgrade",
            onClick: () => navigate({ to: "/onboarding" }),
          },
        }
      );
      return;
    }

    if (!currentUserBusiness) {
      toast.info("Please register your business profile first.");
      navigate({ to: "/onboarding" });
      return;
    }

    if (currentUserBusiness.status !== "approved") {
      toast.error(
        "Your business is awaiting approval. You can read Insights, but publishing is available to approved businesses.",
      );
      return;
    }

    navigate({ to: "/insights/knowledge/new" });
  };

  // Filtered Questions with Mode
  const filteredQuestions = useMemo(() => {
    let list = [...questions];

    if (filterMode === "my" && currentUserBusiness) {
      list = list.filter((q) => q.business_id === currentUserBusiness.id);
    } else if (filterMode === "saved") {
      list = list.filter((q) => savedItemIds.has(q.id));
    }

    return list;
  }, [questions, filterMode, currentUserBusiness, savedItemIds]);

  // Filtered Knowledge Insights with Mode & Sort
  const filteredKnowledge = useMemo(() => {
    let list = [...knowledgeList];

    if (filterMode === "my" && currentUserBusiness) {
      list = list.filter((k) => k.business_id === currentUserBusiness.id);
    } else if (filterMode === "saved") {
      list = list.filter((k) => savedItemIds.has(k.id));
    }

    // Default: Most Recent
    list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return list;
  }, [knowledgeList, filterMode, currentUserBusiness, savedItemIds]);

  // Filtered and paginated list calculation
  const currentList = activeTab === "questions" ? filteredQuestions : filteredKnowledge;
  const totalCount = currentList.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / ITEMS_PER_PAGE));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return currentList.slice(start, start + ITEMS_PER_PAGE);
  }, [currentList, currentPage]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#171F2C] font-sans antialiased selection:bg-[#9d4300] selection:text-white py-6 sm:py-10 pb-24 overflow-x-hidden w-full max-w-full">
      <main className="w-full">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6">
          {/* Single Full-Page White Editorial Card */}
          <div className="bg-white border border-[#E2E8F0] rounded-2xl shadow-xs overflow-hidden">
            {/* Header + Unified Search / Switcher / Filter Bar */}
            <div className="px-5 sm:px-8 pt-6 sm:pt-8 pb-5 border-b border-[#E2E8F0]">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <h1 className="font-sans font-bold text-2xl md:text-3xl text-[#171F2C] tracking-tight">
                    Insights
                  </h1>
                  {isAdmin && (
                    <span className="inline-flex items-center text-[10px] font-mono uppercase tracking-wider font-bold px-2 py-0.5 rounded bg-amber-500/10 text-orange-700 border border-orange-300/60">
                      Admin
                    </span>
                  )}
                </div>

                {activeTab === "questions" ? (
                  <button
                    type="button"
                    id="btn-ask-question"
                    onClick={handleAskClick}
                    title={isCommunityMember ? "Verified Business required to post questions. Community members can read and comment." : undefined}
                    className="px-3.5 sm:px-4 py-2 rounded-full bg-[#0F172A] text-white text-xs hover:bg-[#1E293B] transition-colors flex items-center justify-center gap-1.5 shadow-2xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Ask Question</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    id="btn-share-knowledge"
                    onClick={handleShareKnowledgeClick}
                    disabled={isCommunityMember}
                    aria-disabled={isCommunityMember}
                    title={isCommunityMember ? "Verified Business required to share knowledge. Community members can read and comment." : undefined}
                    className="px-3.5 sm:px-4 py-2 rounded-full bg-[#0F172A] text-white text-xs hover:bg-[#1E293B] transition-colors flex items-center justify-center gap-1.5 shadow-2xs font-semibold cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#0F172A]"
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>Share Knowledge</span>
                  </button>
                )}
              </div>

              {/* Search Bar (left) + Questions/Knowledge Tabs Switcher & Filter Icon Dropdown (right) */}
              <div className="mt-5 flex flex-col sm:flex-row sm:items-center gap-3">
                <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchQuery(val);
                      if (!val.trim() && appliedSearch) {
                        setAppliedSearch("");
                        setCurrentPage(1);
                      }
                    }}
                    placeholder={
                      activeTab === "questions"
                        ? "Search questions..."
                        : "Search articles..."
                    }
                    aria-label="Search insights"
                    className="w-full h-10 pl-10 pr-9 bg-[#F8FAFC] border border-[#E2E8F0] rounded-full text-base md:text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0F172A] focus:bg-white transition-colors [&::-webkit-search-cancel-button]:hidden"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        if (appliedSearch) {
                          setAppliedSearch("");
                          setCurrentPage(1);
                        }
                      }}
                      aria-label="Clear search"
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                  <Tabs
                    value={activeTab}
                    onValueChange={(value) => {
                      if (value === "questions" || value === "knowledge") {
                        handleTabChange(value);
                      }
                    }}
                    className="shrink-0"
                  >
                    <TabsList
                      aria-label="Insights type"
                      className="w-auto inline-flex items-center bg-[#F1F5F9] p-1 gap-0.5 border border-[#E2E8F0]/80 border-b-[#E2E8F0]/80 rounded-full h-10"
                    >
                      <TabsTrigger
                        value="questions"
                        className="rounded-full border-b-0 data-[state=active]:border-b-0 data-[state=active]:border-transparent px-4 py-1.5 font-sans text-xs font-semibold normal-case tracking-normal text-[#64748B] hover:text-[#0F172A] data-[state=active]:bg-white data-[state=active]:text-[#0F172A] data-[state=active]:shadow-xs"
                      >
                        Questions
                      </TabsTrigger>
                      <TabsTrigger
                        value="knowledge"
                        className="rounded-full border-b-0 data-[state=active]:border-b-0 data-[state=active]:border-transparent px-4 py-1.5 font-sans text-xs font-semibold normal-case tracking-normal text-[#64748B] hover:text-[#0F172A] data-[state=active]:bg-white data-[state=active]:text-[#0F172A] data-[state=active]:shadow-xs"
                      >
                        Knowledge
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="Filter topics"
                        title={selectedTopic !== "All" ? `Topic: ${selectedTopicLabel}` : "Filter by topic"}
                        className={cn(
                          "relative w-10 h-10 rounded-full border flex items-center justify-center transition-colors cursor-pointer shrink-0",
                          selectedTopic !== "All"
                            ? "bg-[#0F172A] text-white border-[#0F172A]"
                            : "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#0F172A]",
                        )}
                      >
                        <SlidersHorizontal className="w-4 h-4" />
                        {selectedTopic !== "All" && (
                          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#EA580C] border-2 border-white" />
                        )}
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-60 h-72 max-h-72 overflow-y-auto bg-white border border-[#E2E8F0] shadow-lg rounded-xl p-1.5"
                    >
                      <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] px-2.5 py-1.5">
                        Topics
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={selectedTopic}
                        onValueChange={(val) => {
                          setSelectedTopic(val);
                          setCurrentPage(1);
                        }}
                      >
                        {TOPIC_FILTER_OPTIONS.map((pill) => (
                          <DropdownMenuRadioItem
                            key={pill.value}
                            value={pill.value}
                            className="text-xs font-medium text-[#0F172A] rounded-lg cursor-pointer py-2"
                          >
                            {pill.label}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Active Filters Summary Bar */}
              {(selectedTopic !== "All" || appliedSearch) && (
                <div className="mt-3 flex items-center gap-2 flex-wrap text-xs">
                  {selectedTopic !== "All" && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F1F5F9] text-[#0F172A] font-medium">
                      <span>{selectedTopicLabel}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTopic("All");
                          setCurrentPage(1);
                        }}
                        aria-label="Clear topic filter"
                        className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {appliedSearch && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F1F5F9] text-[#0F172A] font-medium">
                      <span>Search: &ldquo;{appliedSearch}&rdquo;</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setAppliedSearch("");
                          setCurrentPage(1);
                        }}
                        aria-label="Clear search query"
                        className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetAllFilters}
                      className="text-xs text-[#64748B] hover:text-[#0F172A] underline font-medium cursor-pointer ml-1"
                    >
                      Clear all
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Saved / My Articles Filter Banner inside card */}
            {activeTab === "knowledge" && filterMode !== "all" && (
              <div className="flex items-center justify-between bg-[#F8FAFC] border-b border-[#E2E8F0] px-5 sm:px-8 py-3 text-xs">
                <div className="flex items-center gap-2">
                  {filterMode === "my" ? (
                    <User className="w-4 h-4 text-slate-700 shrink-0" />
                  ) : (
                    <Bookmark className="w-4 h-4 text-slate-700 shrink-0" />
                  )}
                  <span className="text-slate-600 font-medium">
                    Filtered by:{" "}
                    <span className="text-slate-900 font-bold">
                      {filterMode === "my" ? "My Articles" : "Saved Articles"}
                    </span>
                  </span>
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white text-slate-700 border border-slate-200 font-bold">
                    {totalCount} {totalCount === 1 ? "article" : "articles"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode("all");
                    navigate({
                      to: "/insights",
                      search: { tab: "knowledge" } as any,
                    });
                  }}
                  className="text-xs text-slate-600 hover:text-slate-950 font-semibold underline cursor-pointer"
                >
                  Show All Articles
                </button>
              </div>
            )}

            {/* Single-Column Medium-Style Article / Question Feed */}
            {loading ? (
              <div className="divide-y divide-[#E2E8F0]/80 px-5 sm:px-8">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="py-6 sm:py-7 animate-pulse space-y-3">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-[#F1F5F9]" />
                      <div className="h-3.5 bg-[#F1F5F9] rounded w-36" />
                    </div>
                    <div className="h-6 bg-[#F1F5F9] rounded w-3/4" />
                    <div className="h-4 bg-[#F1F5F9] rounded w-full" />
                    <div className="h-4 bg-[#F1F5F9] rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : activeTab === "questions" ? (
              paginatedItems.length === 0 ? (
                <div className="px-6 py-16 text-center">
                  <div className="w-12 h-12 rounded-full bg-[#F1F5F9] flex items-center justify-center text-[#575F6E] mx-auto mb-4">
                    <HelpCircle className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-[#0F172A] mb-1">
                    {appliedSearch || selectedTopic !== "All" || filterMode !== "all"
                      ? "No questions match your current filters"
                      : "No peer questions shared yet."}
                  </h3>
                  <p className="text-xs text-[#64748B] max-w-sm mx-auto mb-6 leading-relaxed">
                    {appliedSearch || selectedTopic !== "All" || filterMode !== "all"
                      ? "Try clearing your search query or selecting 'All Topics' to see more."
                      : "Verified operators ask specific, tactical questions to resolve growth bottlenecks."}
                  </p>
                  <Button
                    type="button"
                    onClick={handleAskClick}
                    className="bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold px-4 py-2 rounded-full cursor-pointer"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    Ask First Question
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0]/80 px-5 sm:px-8">
                  {(paginatedItems as Question[]).map((q) => {
                    const perspectiveCount = q._count?.perspectives ?? 0;
                    const isClosed = q.status === "closed";
                    const isSaved = savedItemIds.has(q.id);
                    const isUpvoted = upvotedQuestionIds.has(q.id);
                    const baseUpvotes = Math.max(1, (q.title.length % 15) + perspectiveCount * 3);

                    return (
                      <article
                        key={q.id}
                        className="py-6 sm:py-7 transition-colors group"
                      >
                        {/* Author / Company Byline */}
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <CompanyLogo
                              src={q.business?.logo_url}
                              name={q.business?.company_name}
                              className="w-6 h-6 rounded-full object-contain border border-[#E2E8F0] shrink-0"
                              fallbackClassName="w-6 h-6 rounded-full bg-[#0F172A] text-white flex items-center justify-center font-bold text-[10px] shrink-0"
                              textClassName="text-[9px] font-mono font-bold"
                            />
                            <span className="font-medium text-xs text-[#0F172A] truncate">
                              {q.business?.company_name || "Verified Business"}
                            </span>
                            <span title="Verified Enterprise">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                            </span>
                            <span className="text-[#CBD5E1]">·</span>
                            <span className="text-xs text-[#64748B] whitespace-nowrap">
                              {formatPublishedDate(q.created_at)}
                            </span>
                          </div>

                          {isClosed && (
                            <span className="font-semibold text-[10px] text-amber-800 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-full uppercase tracking-wider shrink-0">
                              Closed
                            </span>
                          )}
                        </div>

                        {/* Article-style Title & Excerpt */}
                        <Link
                          to="/insights/$id"
                          params={{ id: q.slug || q.id }}
                          preload="intent"
                          className="block mt-2.5"
                        >
                          <h2 className="font-display font-bold text-lg sm:text-[22px] text-[#0F172A] group-hover:text-[#334155] transition-colors leading-snug tracking-tight cursor-pointer">
                            {q.title}
                          </h2>
                          <p className="text-sm text-[#475569] leading-relaxed line-clamp-2 mt-1.5">
                            {q.description}
                          </p>
                        </Link>

                        {/* Footer Metadata & Actions */}
                        <div className="mt-4 flex items-center justify-between gap-3 text-xs">
                          <div className="flex items-center gap-3 text-[#64748B] flex-wrap">
                            {q.topic && (
                              <span className="font-medium text-[11px] text-[#475569] bg-[#F1F5F9] px-2.5 py-1 rounded-full">
                                {q.topic}
                              </span>
                            )}

                            {isAdmin ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setIncreaseViewsTarget({
                                    id: q.id,
                                    title: q.title,
                                    type: "question",
                                    currentViews: q.views || 0,
                                  })
                                }
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded-full cursor-pointer transition-colors"
                                title="Admin: Boost Views"
                              >
                                <Eye className="w-3.5 h-3.5 text-slate-500" />
                                <span>{formatCompactNumber(q.views ?? 0)}</span>
                                <TrendingUp className="w-3 h-3 text-emerald-600 ml-0.5" />
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B]">
                                <Eye className="w-3.5 h-3.5 text-slate-400" />
                                <span>{formatCompactNumber(q.views ?? 0)}</span>
                              </span>
                            )}

                            <span className="inline-flex items-center gap-1 text-[#64748B]">
                              <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                              <span>
                                {perspectiveCount} {perspectiveCount === 1 ? "Answer" : "Answers"}
                              </span>
                            </span>

                            <button
                              type="button"
                              onClick={(e) => toggleUpvote(q.id, e)}
                              className="inline-flex items-center gap-1 hover:text-[#0F172A] transition-colors cursor-pointer"
                              title="Upvote"
                            >
                              <ThumbsUp
                                className={cn(
                                  "w-3.5 h-3.5",
                                  isUpvoted ? "text-[#059669] fill-[#059669]" : "text-slate-400",
                                )}
                              />
                              <span className="font-mono text-[11px]">{baseUpvotes + (isUpvoted ? 1 : 0)}</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => toggleBookmark(q.id, e)}
                              className="p-1.5 rounded-full text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                              title={isSaved ? "Saved" : "Save"}
                              aria-label={isSaved ? "Remove bookmark" : "Bookmark question"}
                            >
                              {isSaved ? (
                                <BookmarkCheck className="w-4 h-4 text-[#059669]" />
                              ) : (
                                <Bookmark className="w-4 h-4" />
                              )}
                            </button>

                            <Link
                              to="/insights/$id"
                              params={{ id: q.slug || q.id }}
                              preload="intent"
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#0F172A] hover:text-white hover:border-[#0F172A] text-[#0F172A] text-xs font-semibold px-3.5 py-1.5 transition-colors"
                            >
                              <span>Join discussion</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )
            ) : paginatedItems.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <div className="w-12 h-12 rounded-full bg-[#F1F5F9] flex items-center justify-center text-[#575F6E] mx-auto mb-4">
                  <Lightbulb className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#0F172A] mb-1">
                  {appliedSearch || selectedTopic !== "All" || filterMode !== "all"
                    ? "No knowledge articles match your current filters"
                    : "No operator knowledge published yet."}
                </h3>
                <p className="text-xs text-[#64748B] max-w-sm mx-auto mb-6 leading-relaxed">
                  {appliedSearch || selectedTopic !== "All" || filterMode !== "all"
                    ? "Try resetting your filters or clearing your search query to see more."
                    : "Approved businesses document their operational wins, distribution playbooks, and battle-tested frameworks."}
                </p>
                <Button
                  type="button"
                  onClick={handleShareKnowledgeClick}
                  disabled={isCommunityMember}
                  aria-disabled={isCommunityMember}
                  title={isCommunityMember ? "Verified Business required to share knowledge. Community members can read and comment." : undefined}
                  className="bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold px-4 py-2 rounded-full cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-[#0F172A]"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  Publish First Article
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]/80 px-5 sm:px-8">
                {(paginatedItems as KnowledgeInsight[]).map((k) => {
                  const isSaved = savedItemIds.has(k.id);

                  return (
                    <article
                      key={k.id}
                      className="py-6 sm:py-7 transition-colors group"
                    >
                      {/* Author / Company Byline */}
                      <div className="flex items-center gap-2 min-w-0 text-xs">
                        <CompanyLogo
                          src={k.business?.logo_url}
                          name={k.business?.company_name}
                          className="w-6 h-6 rounded-full object-contain border border-[#E2E8F0] shrink-0"
                          fallbackClassName="w-6 h-6 rounded-full bg-[#0F172A] text-white flex items-center justify-center font-bold text-[10px] shrink-0"
                          textClassName="text-[9px] font-mono font-bold"
                        />
                        <span className="font-medium text-xs text-[#0F172A] truncate">
                          {k.business?.company_name || "Verified Business"}
                        </span>
                        <span title="Verified Enterprise">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                        </span>
                        <span className="text-[#CBD5E1]">·</span>
                        <span className="text-xs text-[#64748B] whitespace-nowrap">
                          {formatPublishedDate(k.published_at || k.created_at)}
                        </span>
                      </div>

                      {/* Article Title & Excerpt */}
                      <Link
                        to="/insights/knowledge/$id"
                        params={{ id: k.slug || k.id }}
                        preload="intent"
                        className="block mt-2.5"
                      >
                        <h2 className="font-display font-bold text-lg sm:text-[22px] text-[#0F172A] group-hover:text-[#334155] transition-colors leading-snug tracking-tight cursor-pointer">
                          {k.title}
                        </h2>
                        <p className="text-sm text-[#475569] leading-relaxed line-clamp-2 mt-1.5">
                          {(k as any).summary || k.content}
                        </p>
                      </Link>

                      {/* Footer Metadata & Actions */}
                      <div className="mt-4 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-3 text-[#64748B] flex-wrap">
                          {k.topic && (
                            <span className="font-medium text-[11px] text-[#475569] bg-[#F1F5F9] px-2.5 py-1 rounded-full">
                              {k.topic}
                            </span>
                          )}

                          {isAdmin ? (
                            <button
                              type="button"
                              onClick={() =>
                                setIncreaseViewsTarget({
                                  id: k.id,
                                  title: k.title,
                                  type: "knowledge",
                                  currentViews: k.views || 0,
                                })
                              }
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 rounded-full cursor-pointer transition-colors"
                              title="Admin: Boost Views"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-500" />
                              <span>{formatCompactNumber(k.views ?? 0)}</span>
                              <TrendingUp className="w-3 h-3 text-emerald-600 ml-0.5" />
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B]">
                              <Eye className="w-3.5 h-3.5 text-slate-400" />
                              <span>{formatCompactNumber(k.views ?? 0)}</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => toggleBookmark(k.id, e)}
                            className="p-1.5 rounded-full text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                            title={isSaved ? "Saved" : "Save"}
                            aria-label={isSaved ? "Remove bookmark" : "Bookmark article"}
                          >
                            {isSaved ? (
                              <BookmarkCheck className="w-4 h-4 text-[#059669]" />
                            ) : (
                              <Bookmark className="w-4 h-4" />
                            )}
                          </button>

                          <Link
                            to="/insights/knowledge/$id"
                            params={{ id: k.slug || k.id }}
                            preload="intent"
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#0F172A] hover:text-white hover:border-[#0F172A] text-[#0F172A] text-xs font-semibold px-3.5 py-1.5 transition-colors"
                          >
                            <span>Read article</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Pagination Footer Integrated in the Same White Card */}
            {totalCount > 0 && (
              <div className="px-5 sm:px-8 py-4 border-t border-[#E2E8F0] bg-[#F8FAFC]/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B]">
                <div>
                  Showing{" "}
                  <span className="font-semibold text-[#0F172A]">
                    {Math.min(1 + (currentPage - 1) * ITEMS_PER_PAGE, totalCount)} –{" "}
                    {Math.min(currentPage * ITEMS_PER_PAGE, totalCount)}
                  </span>{" "}
                  of <span className="font-semibold text-[#0F172A]">{totalCount}</span>{" "}
                  {activeTab === "questions" ? "questions" : "articles"}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    Previous
                  </button>

                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setCurrentPage(p)}
                      className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                        currentPage === p
                          ? "bg-[#0F172A] text-white"
                          : "border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A]"
                      }`}
                    >
                      {p}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-slate-50 text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* ═══════════════════════════════════════════════════════════════════
          DIALOGS & MODALS
          ═══════════════════════════════════════════════════════════════════ */}


      <AskQuestionDialog
        open={askModalOpen}
        onOpenChange={setAskModalOpen}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["questions-list"] });
          queryClient.invalidateQueries({ queryKey: ["all-questions-stats"] });
        }}
      />

      <ShareInsightDialog
        open={shareInsightModalOpen}
        onOpenChange={setShareInsightModalOpen}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["knowledge-list"] });
          queryClient.invalidateQueries({ queryKey: ["all-knowledge-stats"] });
        }}
      />

      {isAdmin && (
        <>
          <AdminCreateQuestionDialog
            open={adminCreateQuestionOpen}
            onOpenChange={setAdminCreateQuestionOpen}
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ["questions-list"] });
              queryClient.invalidateQueries({ queryKey: ["all-questions-stats"] });
              getAdminInsights()
                .then((res) => {
                  if (res?.businesses) setAdminBusinesses(res.businesses);
                })
                .catch(() => {});
            }}
            businesses={adminBusinesses}
          />
          <AdminCreateKnowledgeDialog
            open={adminCreateKnowledgeOpen}
            onOpenChange={setAdminCreateKnowledgeOpen}
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ["knowledge-list"] });
              queryClient.invalidateQueries({ queryKey: ["all-knowledge-stats"] });
              getAdminInsights()
                .then((res) => {
                  if (res?.businesses) setAdminBusinesses(res.businesses);
                })
                .catch(() => {});
            }}
            businesses={adminBusinesses}
          />
          <AdminIncreaseViewsDialog
            open={!!increaseViewsTarget}
            onOpenChange={(open) => !open && setIncreaseViewsTarget(null)}
            item={increaseViewsTarget}
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ["questions-list"] });
              queryClient.invalidateQueries({ queryKey: ["knowledge-list"] });
              queryClient.invalidateQueries({ queryKey: ["all-questions-stats"] });
              queryClient.invalidateQueries({ queryKey: ["all-knowledge-stats"] });
            }}
          />
        </>
      )}

      {shareItem && (
        <ShareModal
          open={!!shareItem}
          onOpenChange={(open) => !open && setShareItem(null)}
          title={shareItem.title}
          topic={shareItem.topic}
          authorName={shareItem.authorName}
          urlPath={shareItem.urlPath}
          type={shareItem.type}
        />
      )}

      {/* Public user discussion login prompt modal */}
      <InsightsPublicAuthPromptModal
        open={publicAuthPromptOpen}
        onOpenChange={(val) => {
          setPublicAuthPromptOpen(val);
          if (!val) {
            markGlobalAuthPromptShown();
          }
        }}
        onOpenContributorSetup={() => setContributorModalOpen(true)}
        tabName={activeTab}
      />

      {/* 3-Screen Contributor Profile Setup Modal */}
      <CommunityContributorAuthModal
        open={contributorModalOpen}
        onOpenChange={setContributorModalOpen}
        pendingComment=""
        itemType={activeTab === "knowledge" ? "knowledge" : "question"}
        itemId={`insights-${activeTab}`}
        itemTitle={activeTab === "knowledge" ? "The Relay Knowledge Base" : "The Relay Questions & Discussions"}
        onCommentPublished={() => {
          queryClient.invalidateQueries({ queryKey: ["questions-list"] });
          queryClient.invalidateQueries({ queryKey: ["knowledge-list"] });
        }}
      />
    </div>
  );
}
