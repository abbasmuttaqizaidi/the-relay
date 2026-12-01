import React, { useState, useEffect, useRef } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUp,
  MessageSquare,
  ShieldCheck,
  Building2,
  User,
  MoreHorizontal,
  Loader2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Trash2,
  Link as LinkIcon,
  Clock,
} from "lucide-react";
import { CompanyLogo } from "@/components/company-logo";
import { toast } from "sonner";
import {
  InsightComment,
  CommentAuthorType,
  Business,
  User as UserTypeModel,
} from "@/types";
import { getInsightComments } from "@/functions/getInsightComments";
import {
  postInsightComment,
  upvoteInsightComment,
  deleteInsightComment,
  getAdminApprovedBusinesses,
} from "@/functions/postInsightComment";
import { getCommunityProfile } from "@/functions/communityProfile";
import { InsightsPublicAuthPromptModal } from "./InsightsPublicAuthPromptModal";
import { formatTimeAgo, getCompanyInitials } from "@/lib/utils";
import {
  AdminEditPostTimeDialog,
  type AdminEditPostTimeTarget,
} from "@/components/admin/AdminEditPostTimeDialog";
import {
  savePendingCommentSession,
  getPendingCommentSession,
  clearPendingCommentSession,
  saveArticleCommentDraft,
  getArticleCommentDraft,
  clearArticleCommentDraft,
  getStoredUpvotedComments,
  saveStoredUpvotedComment,
  markGlobalAuthPromptShown,
} from "@/lib/discussion-session";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/design-system/select";
import { useUser } from "@clerk/tanstack-react-start";

export interface AdminPersonaState {
  enabled: boolean;
  type: "relay_business" | "general_public";
  businessSelectionType: "existing" | "custom";
  businessId: string;
  customCompanyName: string;
  customIndustry: string;
  customLogoUrl: string;
  memberName: string;
  memberTitle: string;
  memberAvatar: string;
  timePreset: "now" | "30m" | "2h" | "yesterday" | "3d" | "custom";
  customCreatedAt: string;
}

export const DEFAULT_ADMIN_PERSONA: AdminPersonaState = {
  enabled: true,
  type: "relay_business",
  businessSelectionType: "existing",
  businessId: "",
  customCompanyName: "",
  customIndustry: "Technology & Software",
  customLogoUrl: "",
  memberName: "Sarah Jenkins",
  memberTitle: "VP of Product & Strategy",
  memberAvatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80",
  timePreset: "now",
  customCreatedAt: "",
};

export function resolveAdminPostTime(persona: AdminPersonaState): string | undefined {
  if (persona.timePreset === "now") return undefined;
  const now = Date.now();
  if (persona.timePreset === "30m") return new Date(now - 30 * 60 * 1000).toISOString();
  if (persona.timePreset === "2h") return new Date(now - 2 * 60 * 60 * 1000).toISOString();
  if (persona.timePreset === "yesterday") return new Date(now - 24 * 60 * 60 * 1000).toISOString();
  if (persona.timePreset === "3d") return new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString();
  if (persona.timePreset === "custom" && persona.customCreatedAt) {
    const d = new Date(persona.customCreatedAt);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  return undefined;
}

interface InsightDiscussionSectionProps {
  itemType: "question" | "knowledge";
  itemId: string;
  itemTitle?: string;
  currentUserBusiness?: Business | null;
  isSignedIn?: boolean;
  isAdmin?: boolean;
}

export function InsightDiscussionSection({
  itemType,
  itemId,
  itemTitle,
  currentUserBusiness,
  isSignedIn,
  isAdmin,
}: InsightDiscussionSectionProps) {
  const { user: clerkUser } = useUser();
  const [comments, setComments] = useState<InsightComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [content, setContent] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [showIdentitySwitch, setShowIdentitySwitch] = useState(false);

  // Active filter tab: "all" | "verified" | "team"
  const [activeTab, setActiveTab] = useState<"all" | "verified" | "team">("all");

  // Pagination / visible count
  const [visibleCount, setVisibleCount] = useState(5);

  // Admin session and demo persona state
  const [effectiveIsAdmin, setEffectiveIsAdmin] = useState(
    Boolean(isAdmin || (typeof document !== "undefined" && document.cookie.includes("relay_admin_token=")))
  );
  const [adminPersona, setAdminPersona] = useState<AdminPersonaState>(DEFAULT_ADMIN_PERSONA);
  const [adminBusinesses, setAdminBusinesses] = useState<
    Array<{ id: string; company_name: string; industry: string; logo_url: string | null }>
  >([]);

  useEffect(() => {
    if (typeof document !== "undefined" && document.cookie.includes("relay_admin_token=")) {
      setEffectiveIsAdmin(true);
    } else if (isAdmin) {
      setEffectiveIsAdmin(true);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (effectiveIsAdmin) {
      getAdminApprovedBusinesses()
        .then((businesses) => {
          if (businesses && businesses.length > 0) {
            setAdminBusinesses(businesses);
            setAdminPersona((prev) => ({
              ...prev,
              businessId: prev.businessId || businesses[0].id,
            }));
          }
        })
        .catch(() => {});
    }
  }, [effectiveIsAdmin]);

  // Identity selector state (strictly authenticated: verified business or verified community contributor)
  const [selectedRole, setSelectedRole] = useState<CommentAuthorType>(
    currentUserBusiness ? "relay_business" : "general_public"
  );
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalPendingText, setAuthModalPendingText] = useState("");
  const [pendingParentId, setPendingParentId] = useState<string | null>(null);
  const [authModalTrigger, setAuthModalTrigger] = useState<"comment" | "upvote" | "landing">("comment");
  const [upvotedIds, setUpvotedIds] = useState<Set<string>>(new Set());
  const [upvotingIds, setUpvotingIds] = useState<Set<string>>(new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [communityUser, setCommunityUser] = useState<UserTypeModel | null>(null);
  const [editTimeTarget, setEditTimeTarget] = useState<AdminEditPostTimeTarget | null>(null);
  const [editTimeModalOpen, setEditTimeModalOpen] = useState(false);

  const [profileLoading, setProfileLoading] = useState(Boolean(isSignedIn));
  const [showFloatingButton, setShowFloatingButton] = useState(false);
  const hasAutoPublishedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleScroll = () => {
      // 1. If contributor auth modal is open, or user is replying, hide floating CTA
      if (authModalOpen || replyToId !== null) {
        setShowFloatingButton(false);
        return;
      }

      const scrollY = window.scrollY || window.pageYOffset;
      const windowHeight = window.innerHeight;
      const discussionEl = document.getElementById("discussion-system") || document.getElementById("discussion");

      if (!discussionEl) {
        setShowFloatingButton(false);
        return;
      }

      const rect = discussionEl.getBoundingClientRect();

      // 2. Strict Scroll & Position Verification:
      // - Must not show at the top or in the middle of reading the article (scrollY > 300 required)
      // - Discussion section is "approaching" when it's within 500px below viewport
      // - If rect.top <= windowHeight * 0.45, discussion header is already on screen or scrolled above (user is in discussion comments)
      const isPastTop = scrollY > 300;
      const isApproachingDiscussion = rect.top <= windowHeight + 500;
      const isDiscussionAlreadyInView = rect.top <= windowHeight * 0.45;

      const shouldShow = isPastTop && isApproachingDiscussion && !isDiscussionAlreadyInView;
      setShowFloatingButton(shouldShow);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
    };
  }, [loading, comments.length, authModalOpen, replyToId]);

  const handleScrollToDiscussion = (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    setShowFloatingButton(false);
    const el = document.getElementById("discussion-system") || document.getElementById("discussion");
    if (el) {
      const yOffset = -72;
      const y = el.getBoundingClientRect().top + (window.scrollY || window.pageYOffset) + yOffset;
      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top: y, behavior: prefersReducedMotion ? "auto" : "smooth" });
    }
    if (typeof window !== "undefined" && window.history?.replaceState) {
      window.history.replaceState(null, "", "#discussion-system");
    }
  };

  // Auto-scroll to discussion section or specific comment when page loads or navigates with hash
  useEffect(() => {
    if (typeof window === "undefined") return;
    const h = window.location.hash || "";
    if (h.toLowerCase().includes("discussion") || h.startsWith("#comment-")) {
      const targetId = h.startsWith("#comment-") ? h.slice(1) : "discussion-system";
      const timer = setTimeout(() => {
        const el = document.getElementById(targetId) || document.getElementById("discussion-system") || document.getElementById("discussion");
        if (el) {
          const yOffset = -76;
          const y = el.getBoundingClientRect().top + (window.scrollY || window.pageYOffset) + yOffset;
          const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.scrollTo({ top: y, behavior: prefersReducedMotion ? "auto" : "smooth" });
        }
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [itemId]);

  useEffect(() => {
    if (currentUserBusiness && selectedRole === "general_public") {
      setSelectedRole("relay_business");
    }
  }, [currentUserBusiness]);

  useEffect(() => {
    if (isSignedIn) {
      setProfileLoading(true);
      getCommunityProfile()
        .then((profile) => {
          if (profile) {
            setCommunityUser(profile);
            if (profile.profile_type === "community_member" && !currentUserBusiness) {
              setSelectedRole("general_public");
            }
          }
        })
        .catch(() => {})
        .finally(() => {
          setProfileLoading(false);
        });
    } else {
      setProfileLoading(false);
    }
  }, [isSignedIn, currentUserBusiness]);

  // Auto-publish pending draft when user returns authenticated from sign up / sign in modal
  const publishPendingComment = async (text: string, pId?: string | null) => {
    if (!text || !text.trim()) return;
    try {
      setSubmitting(true);
      const sessionDraft = getPendingCommentSession(itemId)?.draft;
      const effectiveAuthorName =
        currentUserBusiness?.company_name ||
        communityUser?.name ||
        sessionDraft?.fullName ||
        "Community Member";

      const effectiveAuthorTitle =
        currentUserBusiness
          ? "Relay Verified"
          : communityUser?.title || sessionDraft?.currentRole || undefined;

      const effectiveAuthorAvatar = currentUserBusiness
        ? currentUserBusiness.logo_url || undefined
        : communityUser?.avatar_url || clerkUser?.imageUrl || undefined;

      const created = await postInsightComment({
        data: {
          item_type: itemType,
          item_id: itemId,
          author_type: currentUserBusiness ? "relay_business" : "general_public",
          content: text.trim(),
          author_name: effectiveAuthorName,
          author_title: effectiveAuthorTitle,
          author_avatar: effectiveAuthorAvatar,
          business_id: currentUserBusiness?.id,
          parent_id: pId || undefined,
        },
      });

      if (created) {
        if (pId) {
          setComments((prev) =>
            prev.map((c) =>
              c.id === pId ? { ...c, replies: [...(c.replies || []), created] } : c
            )
          );
        } else {
          setComments((prev) => [created, ...prev]);
          setContent("");
        }
        clearPendingCommentSession(itemId);
        clearArticleCommentDraft(itemId);
        toast.success("Welcome to The Relay! Your perspective has been published.");
      }
    } catch (err: any) {
      console.warn("[InsightDiscussionSection] Error auto-posting comment:", err);
      if (!pId) setContent(text);
    } finally {
      setSubmitting(false);
    }
  };

  // Synchronize and restore drafted comment strictly for this specific article itemId
  useEffect(() => {
    hasAutoPublishedRef.current = false;
    if (!itemId) {
      setContent("");
      return;
    }
    const savedDraft = getArticleCommentDraft(itemId) || getPendingCommentSession(itemId)?.content || "";
    if (savedDraft) {
      setContent(savedDraft);
    } else {
      setContent("");
    }
  }, [itemId]);

  // Listen for comment publication events across modals or tabs
  useEffect(() => {
    if (typeof window === "undefined" || !itemId) return;
    const handleCommentEvent = (e: any) => {
      if (e?.detail?.itemId === itemId) {
        setContent("");
        clearPendingCommentSession(itemId);
        clearArticleCommentDraft(itemId);
        loadComments();
      }
    };
    window.addEventListener("relay_comment_published", handleCommentEvent);
    return () => window.removeEventListener("relay_comment_published", handleCommentEvent);
  }, [itemId]);

  useEffect(() => {
    setUpvotedIds(getStoredUpvotedComments());

    if (!isSignedIn || !itemId) return;

    if (!hasAutoPublishedRef.current) {
      const pending = getPendingCommentSession(itemId);
      const draftText = (pending?.content || getArticleCommentDraft(itemId) || content).trim();

      if (draftText) {
        if (currentUserBusiness || communityUser?.name || clerkUser) {
          hasAutoPublishedRef.current = true;
          publishPendingComment(draftText, pending?.parentId);
        }
      }
    }

    try {
      const pendingUpvoteId = sessionStorage.getItem(`relay_pending_upvote_${itemId}`);
      if (pendingUpvoteId) {
        sessionStorage.removeItem(`relay_pending_upvote_${itemId}`);
        handleUpvote(pendingUpvoteId);
      }
    } catch {}
  }, [itemId, isSignedIn, communityUser, currentUserBusiness, profileLoading]);

  const loadComments = async () => {
    try {
      setLoading(true);
      const data = await getInsightComments({
        data: { item_type: itemType, item_id: itemId },
      });
      setComments(data || []);
    } catch (err) {
      console.warn("[InsightDiscussionSection] Error loading comments:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (itemId) {
      loadComments();
    }
  }, [itemId]);

  // When comments finish loading, ensure viewport is positioned at targeted comment if hash is present
  useEffect(() => {
    if (typeof window === "undefined" || loading || comments.length === 0) return;
    const h = window.location.hash || "";
    if (h.startsWith("#comment-")) {
      const targetId = h.slice(1);
      const timer = setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) {
          const yOffset = -76;
          const y = el.getBoundingClientRect().top + (window.scrollY || window.pageYOffset) + yOffset;
          const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.scrollTo({ top: y, behavior: prefersReducedMotion ? "auto" : "smooth" });
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [loading, comments.length]);

  const handlePostComment = async (parentId?: string, personaOverride?: AdminPersonaState) => {
    if (submitting) return;

    const textToSubmit = parentId ? replyContent.trim() : content.trim();
    if (!textToSubmit) {
      toast.error("Please enter a perspective.");
      return;
    }

    if (textToSubmit.length < 3) {
      toast.error("Response must be at least 3 characters.");
      return;
    }

    // Unauthenticated user -> Save draft and open the sign-up modal ("Your response could be valuable to someone else")
    if (!isSignedIn && !effectiveIsAdmin) {
      setAuthModalTrigger("comment");
      setAuthModalPendingText(textToSubmit);
      setPendingParentId(parentId || null);
      savePendingCommentSession(itemId, {
        content: textToSubmit,
        parentId: parentId || undefined,
        timestamp: Date.now(),
      });
      saveArticleCommentDraft(itemId, textToSubmit);
      try {
        sessionStorage.setItem("relay_pending_contributor_onboarding", "true");
        sessionStorage.setItem("relay_pending_item_id", itemId);
      } catch (_) {}
      setAuthModalOpen(true);
      return;
    }

    try {
      setSubmitting(true);

      const activePersona = personaOverride || adminPersona;
      let effectiveAuthorType: CommentAuthorType = selectedRole;
      let effectiveAuthorName =
        selectedRole === "relay_business"
          ? currentUserBusiness?.company_name || "Relay Verified Business"
          : communityUser?.name ||
            (selectedRole === "business_member" ? "Associate Member" : "Community Contributor");

      let effectiveAuthorTitle: string | undefined =
        selectedRole === "relay_business"
          ? "Relay Verified"
          : selectedRole === "business_member"
          ? communityUser?.title || "Associate Member"
          : communityUser?.title || undefined;

      let effectiveAuthorAvatar: string | undefined =
        selectedRole === "relay_business"
          ? currentUserBusiness?.logo_url || undefined
          : communityUser?.avatar_url || clerkUser?.imageUrl || undefined;

      let effectiveBusinessId: string | undefined =
        selectedRole === "relay_business" || selectedRole === "business_member"
          ? currentUserBusiness?.id
          : undefined;

      let effectiveCustomCompanyName: string | undefined;
      let effectiveCustomIndustry: string | undefined;
      let effectiveCustomLogoUrl: string | undefined;
      let effectiveCreatedAt: string | undefined;

      // When admin demo posting is active
      if (effectiveIsAdmin && activePersona.enabled) {
        effectiveCreatedAt = resolveAdminPostTime(activePersona);
        effectiveAuthorType = activePersona.type;
        if (activePersona.type === "relay_business") {
          if (activePersona.businessSelectionType === "existing" && activePersona.businessId) {
            effectiveBusinessId = activePersona.businessId;
            const chosen = adminBusinesses.find((b) => b.id === activePersona.businessId);
            effectiveAuthorName = chosen?.company_name || "Relay Verified Business";
            effectiveAuthorTitle = "Relay Verified";
            effectiveAuthorAvatar = chosen?.logo_url || undefined;
          } else {
            effectiveCustomCompanyName = activePersona.customCompanyName.trim() || "Relay Verified Partner";
            effectiveAuthorName = effectiveCustomCompanyName;
            effectiveAuthorTitle = "Relay Verified";
            effectiveAuthorAvatar = activePersona.customLogoUrl.trim() || undefined;
            effectiveCustomIndustry = activePersona.customIndustry.trim() || "Technology & Software";
            effectiveCustomLogoUrl = activePersona.customLogoUrl.trim() || undefined;
          }
        } else {
          // general_public (Community Member)
          effectiveBusinessId = undefined;
          effectiveAuthorName = activePersona.memberName.trim() || "Community Member";
          effectiveAuthorTitle = activePersona.memberTitle.trim() || "Contributor";
          effectiveAuthorAvatar = activePersona.memberAvatar.trim() || undefined;
        }
      }

      const created = await postInsightComment({
        data: {
          item_type: itemType,
          item_id: itemId,
          author_type: effectiveAuthorType,
          content: textToSubmit,
          author_name: effectiveAuthorName,
          author_title: effectiveAuthorTitle,
          author_avatar: effectiveAuthorAvatar,
          business_id: effectiveBusinessId,
          custom_company_name: effectiveCustomCompanyName,
          custom_industry: effectiveCustomIndustry,
          custom_logo_url: effectiveCustomLogoUrl,
          created_at: effectiveCreatedAt,
          parent_id: parentId || undefined,
        },
      });

      if (!created) {
        toast.error("Failed to post response. Please try again.");
        return;
      }

      if (parentId) {
        setComments((prev) =>
          prev.map((c) => {
            if (c.id === parentId) {
              return {
                ...c,
                replies: [...(c.replies || []), created],
              };
            }
            return c;
          })
        );
        setReplyContent("");
        setReplyToId(null);
      } else {
        setComments((prev) => [created, ...prev]);
        setContent("");
        setIsFocused(false);
        setActiveTab("all");
        setVisibleCount((prev) => Math.max(prev, 5));
      }

      clearPendingCommentSession(itemId);
      clearArticleCommentDraft(itemId);
      toast.success(parentId ? "Reply posted successfully." : "Perspective posted successfully.");
    } catch (err: any) {
      console.error("[InsightDiscussionSection] Failed to post comment:", err);
      toast.error(err?.message || "Failed to post response.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpvote = async (commentId: string) => {
    // Unauthenticated user -> Save draft if typed, remember pending upvote, open auth modal
    if (!isSignedIn && !effectiveIsAdmin) {
      const draft = content.trim() || replyContent.trim();
      if (draft) {
        setAuthModalPendingText(draft);
        savePendingCommentSession(itemId, {
          content: draft,
          parentId: replyToId || undefined,
          timestamp: Date.now(),
        });
        saveArticleCommentDraft(itemId, draft);
      } else {
        setAuthModalPendingText("");
      }
      setPendingParentId(null);
      setAuthModalTrigger("upvote");
      try {
        sessionStorage.setItem(`relay_pending_upvote_${itemId}`, commentId);
      } catch {}
      setAuthModalOpen(true);
      return;
    }

    if (upvotedIds.has(commentId)) {
      toast.info("You have already upvoted this perspective.");
      return;
    }

    if (upvotingIds.has(commentId)) {
      return;
    }

    try {
      setUpvotingIds((prev) => new Set([...prev, commentId]));
      const newCount = await upvoteInsightComment({
        data: { comment_id: commentId },
      });
      saveStoredUpvotedComment(commentId);
      setUpvotedIds((prev) => new Set([...prev, commentId]));
      setComments((prev) =>
        prev.map((c) => {
          if (c.id === commentId) return { ...c, upvotes: newCount };
          if (c.replies) {
            return {
              ...c,
              replies: c.replies.map((r) =>
                r.id === commentId ? { ...r, upvotes: newCount } : r
              ),
            };
          }
          return c;
        })
      );
    } catch {
      toast.error("Failed to upvote.");
    } finally {
      setUpvotingIds((prev) => {
        const next = new Set(prev);
        next.delete(commentId);
        return next;
      });
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      setDeletingId(commentId);
      setConfirmDeleteId(null);
      await deleteInsightComment({ data: { comment_id: commentId } });
      setComments((prev) =>
        prev
          .filter((c) => c.id !== commentId)
          .map((c) => ({
            ...c,
            replies: c.replies?.filter((r) => r.id !== commentId) || [],
          }))
      );
      toast.success("Perspective deleted successfully.");
    } catch (err: any) {
      console.error("[InsightDiscussionSection] Delete error:", err);
      toast.error(err?.message || "Failed to delete perspective.");
    } finally {
      setDeletingId(null);
    }
  };

  // Compute counts
  const totalResponses = comments.reduce(
    (acc, curr) => acc + 1 + (curr.replies?.length || 0),
    0
  );

  const verifiedCount = comments.reduce(
    (acc, curr) =>
      acc +
      (curr.author_type === "relay_business" ? 1 : 0) +
      (curr.replies?.filter((r) => r.author_type === "relay_business").length || 0),
    0
  );

  const teamCount = comments.reduce(
    (acc, curr) =>
      acc +
      (curr.author_type !== "relay_business" ? 1 : 0) +
      (curr.replies?.filter((r) => r.author_type !== "relay_business").length || 0),
    0
  );

  // Filter comments based on activeTab
  const filteredComments = comments.filter((comment) => {
    if (activeTab === "all") return true;
    if (activeTab === "verified") {
      return (
        comment.author_type === "relay_business" ||
        (comment.replies && comment.replies.some((r) => r.author_type === "relay_business"))
      );
    }
    if (activeTab === "team") {
      return (
        comment.author_type !== "relay_business" ||
        (comment.replies && comment.replies.some((r) => r.author_type !== "relay_business"))
      );
    }
    return true;
  });

  const visibleComments = filteredComments.slice(0, visibleCount);

  // Active user name for composer
  const activeComposerName =
    effectiveIsAdmin && adminPersona.enabled
      ? adminPersona.type === "relay_business"
        ? adminPersona.businessSelectionType === "existing"
          ? adminBusinesses.find((b) => b.id === adminPersona.businessId)?.company_name || "Relay Verified Business"
          : adminPersona.customCompanyName.trim() || "Verified Business"
        : adminPersona.memberName.trim() || "Community Member"
      : selectedRole === "relay_business"
      ? currentUserBusiness?.company_name || "Relay Verified Business"
      : selectedRole === "business_member"
      ? communityUser?.name || "Associate Contributor"
      : communityUser?.name || (isSignedIn ? "Community Member" : "");

  const activeAvatarInitials = getCompanyInitials(activeComposerName) || "CR";

  return (
    <section className="mt-12 sm:mt-16 pt-8 border-t border-[#c5c6cc]/60 w-full scroll-mt-20" id="discussion-system">
      {/* Anchor for backward compatibility with #discussion */}
      <span id="discussion" className="sr-only" />

      {/* ─────────────────────────────────────────────────────────────
          DISCUSSION & PERSPECTIVES HEADER & FILTER TABS
          (seo_code_guide.md line 577)
          ───────────────────────────────────────────────────────────── */}
      <div className="pb-4 border-b border-[#c5c6cc] mb-6 space-y-3">
        {/* Title and Subheading */}
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-[#010611] tracking-tight">
            Discussion &amp; Perspectives
          </h2>
          <p className="text-xs sm:text-sm text-[#505f76] mt-0.5">
            Insights and commentary from verified operators and practitioners.
          </p>
        </div>

        {/* Responses count and compact dropdown in the exact same row */}
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <span className="text-xs sm:text-[13px] font-medium text-[#505f76] whitespace-nowrap">
            {totalResponses} {totalResponses === 1 ? "response" : "responses"}
          </span>

          {/* User Type Filter Dropdown (Compact Size) */}
          <Select
            value={activeTab}
            onValueChange={(val: "all" | "verified" | "team") => {
              setActiveTab(val);
              setVisibleCount(5);
            }}
          >
            <SelectTrigger className="h-8 w-auto min-w-[130px] sm:min-w-[145px] text-[11px] font-mono uppercase tracking-wider bg-white border-[#c5c6cc] text-[#010611] rounded-[4px] px-2.5 py-1 shadow-2xs hover:border-slate-400 shrink-0">
              <SelectValue placeholder="Filter" />
            </SelectTrigger>
            <SelectContent className="font-mono text-xs">
              <SelectItem value="all">
                All ({totalResponses})
              </SelectItem>
              <SelectItem value="verified">
                Verified ({verifiedCount})
              </SelectItem>
              <SelectItem value="team">
                Team ({teamCount})
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          RESPONSE COMPOSER CARD
          (seo_code_guide.md line 577)
          ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-lg border border-[#c5c6cc] p-4 sm:p-5 mb-8 shadow-xs">
        {/* Admin Demo Mode Switch & Identity Panel */}
        {effectiveIsAdmin && (
          <div className="mb-4 p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-lg space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-slate-950 font-mono">
                  Admin Demo Mode
                </span>
                <span className="text-xs font-semibold text-[#010611]">
                  Post Demo Perspective
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAdminPersona((p) => ({ ...p, enabled: !p.enabled }))}
                className={`text-[11px] font-mono px-2 py-0.5 rounded transition-colors cursor-pointer ${
                  adminPersona.enabled
                    ? "bg-[#010611] text-white font-medium"
                    : "bg-white text-slate-600 border border-slate-300"
                }`}
              >
                {adminPersona.enabled ? "Active" : "Disabled (Post as Self)"}
              </button>
            </div>

            {adminPersona.enabled && (
              <div className="space-y-3 pt-2 border-t border-amber-500/20">
                {/* Persona Type Tabs */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminPersona((p) => ({ ...p, type: "relay_business" }))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      adminPersona.type === "relay_business"
                        ? "bg-[#010611] text-white shadow-xs"
                        : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Verified Network Business</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdminPersona((p) => ({ ...p, type: "general_public" }))}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                      adminPersona.type === "general_public"
                        ? "bg-[#010611] text-white shadow-xs"
                        : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                    }`}
                  >
                    <User className="w-3.5 h-3.5 text-blue-500" />
                    <span>Community Member</span>
                  </button>
                </div>

                {/* If Verified Network Business */}
                {adminPersona.type === "relay_business" && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex items-center gap-4 text-xs">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="topBizMode"
                          checked={adminPersona.businessSelectionType === "existing"}
                          onChange={() => setAdminPersona((p) => ({ ...p, businessSelectionType: "existing" }))}
                          className="accent-slate-950"
                        />
                        <span className="font-medium text-[#010611]">Select Registered Business</span>
                      </label>

                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="topBizMode"
                          checked={adminPersona.businessSelectionType === "custom"}
                          onChange={() => setAdminPersona((p) => ({ ...p, businessSelectionType: "custom" }))}
                          className="accent-slate-950"
                        />
                        <span className="font-medium text-[#010611]">Custom Company Name</span>
                      </label>
                    </div>

                    {adminPersona.businessSelectionType === "existing" ? (
                      <div className="w-full">
                        <select
                          value={adminPersona.businessId}
                          onChange={(e) => setAdminPersona((p) => ({ ...p, businessId: e.target.value }))}
                          className="w-full h-9 bg-white border border-[#c5c6cc] rounded-md px-3 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                        >
                          <option value="" disabled>-- Select a Verified Business --</option>
                          {adminBusinesses.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.company_name} ({b.industry})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          placeholder="Company Name (e.g. Apex Logistics)"
                          value={adminPersona.customCompanyName}
                          onChange={(e) => setAdminPersona((p) => ({ ...p, customCompanyName: e.target.value }))}
                          className="h-8 bg-white border border-[#c5c6cc] rounded-md px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                        />
                        <input
                          type="text"
                          placeholder="Industry (e.g. Supply Chain)"
                          value={adminPersona.customIndustry}
                          onChange={(e) => setAdminPersona((p) => ({ ...p, customIndustry: e.target.value }))}
                          className="h-8 bg-white border border-[#c5c6cc] rounded-md px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                        />
                        <input
                          type="text"
                          placeholder="Logo URL (optional)"
                          value={adminPersona.customLogoUrl}
                          onChange={(e) => setAdminPersona((p) => ({ ...p, customLogoUrl: e.target.value }))}
                          className="h-8 bg-white border border-[#c5c6cc] rounded-md px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* If Community Member */}
                {adminPersona.type === "general_public" && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Full Name (e.g. Sarah Jenkins)"
                      value={adminPersona.memberName}
                      onChange={(e) => setAdminPersona((p) => ({ ...p, memberName: e.target.value }))}
                      className="h-8 bg-white border border-[#c5c6cc] rounded-md px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                    />
                    <input
                      type="text"
                      placeholder="Title / Role (e.g. VP of Ops)"
                      value={adminPersona.memberTitle}
                      onChange={(e) => setAdminPersona((p) => ({ ...p, memberTitle: e.target.value }))}
                      className="h-8 bg-white border border-[#c5c6cc] rounded-md px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                    />
                    <input
                      type="text"
                      placeholder="Avatar Image URL (optional)"
                      value={adminPersona.memberAvatar}
                      onChange={(e) => setAdminPersona((p) => ({ ...p, memberAvatar: e.target.value }))}
                      className="h-8 bg-white border border-[#c5c6cc] rounded-md px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                    />
                  </div>
                )}

                {/* Post Time (Timestamp) Controls */}
                <div className="pt-2 border-t border-amber-500/20 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#010611] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-800" />
                      <span>Post Time (Timestamp)</span>
                    </span>
                    {adminPersona.timePreset !== "now" && (
                      <span className="text-[10px] text-amber-900 font-mono">
                        Relative: {formatTimeAgo(resolveAdminPostTime(adminPersona))}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: "Now", key: "now" },
                      { label: "30m ago", key: "30m" },
                      { label: "2h ago", key: "2h" },
                      { label: "Yesterday", key: "yesterday" },
                      { label: "3d ago", key: "3d" },
                      { label: "Custom...", key: "custom" },
                    ].map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() =>
                          setAdminPersona((p) => ({
                            ...p,
                            timePreset: preset.key as any,
                            customCreatedAt:
                              preset.key === "custom" && !p.customCreatedAt
                                ? new Date().toISOString().slice(0, 16)
                                : p.customCreatedAt,
                          }))
                        }
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                          adminPersona.timePreset === preset.key
                            ? "bg-[#010611] text-white shadow-2xs"
                            : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {adminPersona.timePreset === "custom" && (
                    <div className="pt-1 flex items-center gap-2">
                      <input
                        type="datetime-local"
                        value={adminPersona.customCreatedAt}
                        onChange={(e) =>
                          setAdminPersona((p) => ({ ...p, customCreatedAt: e.target.value }))
                        }
                        className="h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Top bar: Identity info */}
        {isSignedIn || (effectiveIsAdmin && adminPersona.enabled) ? (
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              {/* Avatar or Logo */}
              {effectiveIsAdmin && adminPersona.enabled ? (
                adminPersona.type === "relay_business" ? (
                  <div className="w-6 h-6 rounded-md overflow-hidden bg-[#171f2c] border border-[#c5c6cc] flex items-center justify-center shrink-0">
                    <Building2 className="w-3.5 h-3.5 text-white" />
                  </div>
                ) : adminPersona.memberAvatar ? (
                  <div className="w-6 h-6 rounded-full overflow-hidden border border-[#c5c6cc] shrink-0">
                    <img
                      src={adminPersona.memberAvatar}
                      alt={adminPersona.memberName}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-6 h-6 rounded-full bg-[#f2f4f6] text-[#010611] flex items-center justify-center shrink-0 border border-[#c5c6cc]">
                    <User className="w-3.5 h-3.5 text-[#505f76]" />
                  </div>
                )
              ) : selectedRole === "relay_business" && currentUserBusiness ? (
                <div className="w-6 h-6 rounded-full overflow-hidden bg-[#171f2c] border border-[#c5c6cc] flex items-center justify-center shrink-0">
                  <CompanyLogo
                    name={currentUserBusiness.company_name}
                    src={currentUserBusiness.logo_url}
                    className="w-full h-full object-contain p-0.5"
                  />
                </div>
              ) : (communityUser?.avatar_url || clerkUser?.imageUrl) ? (
                <div className="w-6 h-6 rounded-full overflow-hidden border border-[#c5c6cc] shrink-0">
                  <img
                    src={communityUser?.avatar_url || clerkUser?.imageUrl}
                    alt={communityUser?.name || clerkUser?.fullName || "Avatar"}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <div className="w-6 h-6 rounded-full bg-slate-200 text-[#010611] flex items-center justify-center shrink-0">
                  <User className="w-3.5 h-3.5 text-[#505f76]" />
                </div>
              )}

              <span className="text-xs sm:text-sm text-[#505f76] truncate">
                Responding as{" "}
                <span className="font-semibold text-[#010611]">{activeComposerName}</span>
              </span>
            </div>

            {!effectiveIsAdmin && currentUserBusiness && (
              <button
                type="button"
                onClick={() => setShowIdentitySwitch(!showIdentitySwitch)}
                className="text-[11px] font-medium text-[#505f76] hover:text-[#010611] transition-colors cursor-pointer shrink-0"
              >
                {showIdentitySwitch ? "Close" : "Switch"}
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center pb-2.5 border-b border-[#c5c6cc]/60 mb-3">
            <div className="flex items-center gap-2">
              <div className="w-5 h-5 rounded-full bg-[#f2f4f6] text-[#505f76] flex items-center justify-center text-[10px] font-bold shrink-0 border border-[#c5c6cc]/70">
                <User className="w-3 h-3 text-slate-500" />
              </div>
              <span className="text-xs text-[#505f76] font-medium">
                Add your perspective or experience
              </span>
            </div>
          </div>
        )}

        {/* Collapsible Identity Switch Panel (Only for signed-in users switching roles) */}
        {isSignedIn && showIdentitySwitch && (
          <div className="mb-4 p-3 bg-[#f2f4f6] rounded-lg border border-[#c5c6cc]/70 space-y-3">
            <div className="text-xs font-semibold text-[#010611]">
              Select Perspective Identity
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Option 1: Relay Verified Business */}
              <button
                type="button"
                onClick={() => {
                  setSelectedRole("relay_business");
                  setShowIdentitySwitch(false);
                }}
                disabled={!currentUserBusiness}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                  selectedRole === "relay_business"
                    ? "bg-[#010611] text-white shadow-xs"
                    : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                } ${!currentUserBusiness ? "opacity-40 cursor-not-allowed" : "cursor-pointer"}`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>{currentUserBusiness?.company_name || "Relay Verified Business"}</span>
              </button>

              {/* Option 2: Business Associate */}
              <button
                type="button"
                onClick={() => {
                  if (currentUserBusiness || communityUser?.profile_type === "associate") {
                    setSelectedRole("business_member");
                    setShowIdentitySwitch(false);
                  } else {
                    toast.info("Business Associate perspective is available for verified corporate members.");
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                  selectedRole === "business_member"
                    ? "bg-[#010611] text-white shadow-xs"
                    : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                }`}
              >
                <Building2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>Associate / Team</span>
              </button>

              {/* Option 3: Community Contributor */}
              <button
                type="button"
                onClick={() => {
                  setSelectedRole("general_public");
                  setShowIdentitySwitch(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                  selectedRole === "general_public"
                    ? "bg-[#010611] text-white shadow-xs"
                    : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                }`}
              >
                <User className="w-3.5 h-3.5 text-[#505f76]" />
                <span>Community Contributor</span>
              </button>
            </div>
          </div>
        )}

        {/* Textarea */}
        <textarea
          rows={3}
          maxLength={2000}
          value={content}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => {
            const val = e.target.value;
            setContent(val);
            if (itemId) {
              saveArticleCommentDraft(itemId, val);
            }
          }}
          placeholder="Add your perspective or experience..."
          className="w-full bg-[#f2f4f6]/50 border border-[#c5c6cc] rounded-lg p-3.5 text-[#010611] text-sm placeholder:text-[#505f76] focus:outline-none focus:border-[#010611] focus:bg-white transition-all resize-y"
        />

        {/* Composer Footer: Markdown supported on left, Cancel + Respond on right */}
        <div className="flex items-center justify-between gap-4 mt-2.5 pt-1">
          <span className="text-[11px] text-[#505f76] font-normal">
            Markdown supported
          </span>
          <div className="flex items-center gap-2">
            {(isFocused || content.trim().length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setContent("");
                  setIsFocused(false);
                  setShowIdentitySwitch(false);
                  clearPendingCommentSession(itemId);
                  clearArticleCommentDraft(itemId);
                }}
                className="px-3.5 py-1.5 text-xs sm:text-[13px] font-medium text-[#505f76] hover:text-[#010611] rounded transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePostComment()}
              disabled={submitting || !content.trim()}
              className="px-4 sm:px-5 py-1.5 bg-[#010611] text-white font-medium rounded-lg text-xs sm:text-[13px] hover:bg-[#171f2c] transition-colors disabled:opacity-40 disabled:hover:bg-[#010611] cursor-pointer flex items-center gap-1.5 shadow-xs"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Responding...</span>
                </>
              ) : (
                <span>Respond</span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          PERSPECTIVES FEED / THREADS LIST
          (seo_code_guide.md line 577)
          ───────────────────────────────────────────────────────────── */}
      <div>
        {loading ? (
          <div className="py-12 text-center text-sm text-[#505f76] flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#010611]" />
            <span>Loading perspectives...</span>
          </div>
        ) : filteredComments.length === 0 ? (
          <div className="py-14 text-center space-y-2 border-t border-[#c5c6cc]/60">
            <div className="text-base font-semibold text-[#010611]">
              {activeTab === "verified"
                ? "No verified perspectives yet"
                : activeTab === "team"
                ? "No team perspectives yet"
                : "No perspectives yet"}
            </div>
            <p className="text-xs sm:text-sm text-[#505f76] max-w-sm mx-auto">
              {activeTab === "verified"
                ? "Be the first verified business to contribute an executive perspective."
                : activeTab === "team"
                ? "Be the first associate or contributor to share an operational lesson."
                : "Be the first to share your perspective with verified operators."}
            </p>
          </div>
        ) : (
          <div className="border-t border-[#c5c6cc]/60 divide-y divide-[#c5c6cc]/60">
            {visibleComments.map((comment) => (
              <PerspectiveCommentItem
                key={comment.id}
                comment={comment}
                onUpvote={handleUpvote}
                isUpvoted={upvotedIds.has(comment.id)}
                upvotedIds={upvotedIds}
                onReplyClick={(id) => {
                  if (replyToId !== id) {
                    setReplyContent("");
                  }
                  setReplyToId(replyToId === id ? null : id);
                }}
                replyOpen={replyToId === comment.id}
                replyContent={replyContent}
                onReplyContentChange={setReplyContent}
                onSubmitReply={(persona) => handlePostComment(comment.id, persona)}
                submitting={submitting}
                isAdmin={effectiveIsAdmin}
                isSignedIn={isSignedIn}
                currentUserId={communityUser?.id || currentUserBusiness?.owner_user_id}
                currentUserEmail={clerkUser?.primaryEmailAddress?.emailAddress || clerkUser?.emailAddresses?.[0]?.emailAddress || communityUser?.email}
                currentUserBusiness={currentUserBusiness}
                currentUserName={activeComposerName}
                onDeleteClick={(id) => setConfirmDeleteId(id)}
                deletingId={deletingId}
                adminBusinesses={adminBusinesses}
                defaultAdminPersona={adminPersona}
                onEditTimeClick={(c) => {
                  setEditTimeTarget({
                    id: c.id,
                    title: `Perspective by ${c.author_name}`,
                    type: "comment",
                    currentDate: c.created_at,
                  });
                  setEditTimeModalOpen(true);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* ─────────────────────────────────────────────────────────────
          FOOTER / LOAD REMAINING CONTRIBUTIONS
          (seo_code_guide.md line 577)
          ───────────────────────────────────────────────────────────── */}
      {!loading && filteredComments.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-5 border-t border-[#c5c6cc]/60 mt-2">
          <span className="text-xs sm:text-sm text-[#505f76]">
            Showing {visibleComments.length} of {filteredComments.length} perspectives
          </span>
          {visibleCount < filteredComments.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + 5)}
              className="px-4 py-1.5 bg-white border border-[#c5c6cc] rounded-lg text-xs sm:text-[13px] font-medium text-[#010611] hover:bg-[#f2f4f6] transition-colors cursor-pointer shadow-2xs"
            >
              Load Remaining Contributions
            </button>
          )}
        </div>
      )}

      {/* Sign Up / Authentication Modal (Prompt on Respond or Upvote) */}
      <InsightsPublicAuthPromptModal
        open={authModalOpen}
        onOpenChange={(val) => {
          setAuthModalOpen(val);
          if (!val) {
            setPendingParentId(null);
            markGlobalAuthPromptShown();
          }
        }}
        pendingComment={authModalPendingText || (pendingParentId ? replyContent : content)}
        parentId={pendingParentId}
        itemType={itemType}
        itemId={itemId}
        tabName={itemType === "knowledge" ? "knowledge" : "questions"}
        triggerSource={authModalTrigger}
      />

      {/* ─────────────────────────────────────────────────────────────
          FLOATING "SEE DISCUSSION" ACTION BUTTON (Mobile & Desktop)
          ───────────────────────────────────────────────────────────── */}
      {showFloatingButton && (
        <div className="fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] right-4 sm:bottom-6 sm:right-6 z-40 animate-in fade-in slide-in-from-bottom-3 duration-300">
          <button
            type="button"
            onClick={handleScrollToDiscussion}
            aria-label={`Jump to Discussion & Perspectives${totalResponses > 0 ? ` (${totalResponses} responses)` : ""}`}
            className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#010611] text-white hover:bg-[#171f2c] active:scale-95 shadow-xl border border-slate-700/60 text-xs font-semibold uppercase tracking-wider font-mono cursor-pointer transition-all duration-200 group"
            title="Jump to Discussion & Perspectives"
          >
            <MessageSquare className="w-4 h-4 text-orange-400 group-hover:scale-110 transition-transform" />
            <span>See Discussion</span>
            {totalResponses > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-white text-[10px] font-bold font-mono">
                {totalResponses}
              </span>
            )}
          </button>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl border border-[#c5c6cc] p-6 max-w-sm w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center shrink-0 border border-red-200">
                <Trash2 className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="font-bold text-[#010611] text-base">Delete Perspective?</h3>
                <p className="text-xs text-[#505f76] mt-0.5">This action cannot be undone.</p>
              </div>
            </div>
            <p className="text-xs text-[#505f76] leading-relaxed">
              Are you sure you want to permanently delete this perspective from the discussion?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-[#010611] bg-[#f2f4f6] hover:bg-[#e6e8ea] rounded-md transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteComment(confirmDeleteId)}
                disabled={deletingId === confirmDeleteId}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {deletingId === confirmDeleteId ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <span>Delete</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Edit Post Time Dialog */}
      <AdminEditPostTimeDialog
        open={editTimeModalOpen}
        onOpenChange={setEditTimeModalOpen}
        item={editTimeTarget}
        onSuccess={() => {
          loadComments();
          toast.success("Perspective post time updated.");
        }}
      />
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Perspective Comment Item (Swiss Minimalist Structural Cards)
// (seo_code_guide.md line 577)
// ─────────────────────────────────────────────────────────────────────────
interface PerspectiveCommentItemProps {
  comment: InsightComment;
  onUpvote: (id: string) => void;
  isUpvoted?: boolean;
  upvotedIds?: Set<string>;
  onReplyClick: (id: string) => void;
  replyOpen: boolean;
  replyContent: string;
  onReplyContentChange: (val: string) => void;
  onSubmitReply: (persona?: AdminPersonaState) => void;
  submitting: boolean;
  isReply?: boolean;
  parentAuthorName?: string;
  isAdmin?: boolean;
  isSignedIn?: boolean;
  currentUserId?: string | null;
  currentUserEmail?: string | null;
  currentUserBusiness?: Business | null;
  currentUserName?: string | null;
  onDeleteClick: (id: string) => void;
  deletingId: string | null;
  adminBusinesses?: Array<{ id: string; company_name: string; industry: string; logo_url: string | null }>;
  defaultAdminPersona?: AdminPersonaState;
  onEditTimeClick?: (comment: InsightComment) => void;
}

function PerspectiveCommentItem({
  comment,
  onUpvote,
  isUpvoted = false,
  upvotedIds,
  onReplyClick,
  replyOpen,
  replyContent,
  onReplyContentChange,
  onSubmitReply,
  submitting,
  isReply = false,
  parentAuthorName,
  isAdmin = false,
  isSignedIn = false,
  currentUserId,
  currentUserEmail,
  currentUserBusiness,
  currentUserName,
  onDeleteClick,
  deletingId,
  adminBusinesses,
  defaultAdminPersona,
  onEditTimeClick,
}: PerspectiveCommentItemProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const isBusiness = comment.author_type === "relay_business";
  const isMember = comment.author_type === "business_member";
  const isPublic = comment.author_type === "general_public";

  const [replyPersona, setReplyPersona] = useState<AdminPersonaState>(() => ({
    ...(defaultAdminPersona || DEFAULT_ADMIN_PERSONA),
    businessId: defaultAdminPersona?.businessId || adminBusinesses?.[0]?.id || "",
  }));

  useEffect(() => {
    if (defaultAdminPersona) {
      setReplyPersona((prev) => ({
        ...defaultAdminPersona,
        businessId: prev.businessId || defaultAdminPersona.businessId || adminBusinesses?.[0]?.id || "",
      }));
    }
  }, [defaultAdminPersona, adminBusinesses]);

  const hasReplies = comment.replies && comment.replies.length > 0;
  // Truncate if comment is longer than 280 characters or has 3+ line breaks
  const isLong = comment.content.length > 280 || (comment.content.match(/\n/g) || []).length >= 3;

  // Subtitle / role metadata
  const subTitle = isBusiness
    ? "Enterprise Member"
    : comment.author_title || (isMember ? "Associate Member" : "Contributor");

  const canDelete =
    Boolean(isAdmin) ||
    Boolean(
      isSignedIn &&
        ((comment.user_id && currentUserId && comment.user_id === currentUserId) ||
          (comment.author_email && currentUserEmail && comment.author_email.toLowerCase() === currentUserEmail.toLowerCase()) ||
          (comment.business_id && currentUserBusiness?.id && comment.business_id === currentUserBusiness.id) ||
          (comment.author_name && currentUserName && comment.author_name.toLowerCase() === currentUserName.toLowerCase()))
    );

  const handleCopyLink = () => {
    if (typeof window !== "undefined") {
      const url = `${window.location.origin}${window.location.pathname}#comment-${comment.id}`;
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard
          .writeText(url)
          .then(() => toast.success("Link to perspective copied to clipboard!"))
          .catch(() => toast.info(url));
      } else {
        toast.info(url);
      }
    }
  };

  return (
    <div
      id={`comment-${comment.id}`}
      className={`py-5 sm:py-6 scroll-mt-24 transition-colors duration-300 target:bg-amber-50/60 target:ring-1 target:ring-amber-200 target:rounded-lg target:px-3 target:py-3 ${
        isReply ? "py-2.5 first:pt-1" : ""
      }`}
    >
      {/* Top Row: Author avatar + info + more menu */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {/* Avatar rendering: Square rounded for verified business, circle for individuals */}
          {isBusiness ? (
            <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#171f2c] border border-[#c5c6cc] flex items-center justify-center shrink-0">
              <CompanyLogo
                name={comment.author_name}
                src={comment.business?.logo_url}
                className="w-full h-full object-contain p-0.5"
              />
            </div>
          ) : comment.author_avatar ? (
            <div className="w-9 h-9 rounded-full overflow-hidden border border-[#c5c6cc] bg-[#f2f4f6] shrink-0">
              <img
                src={comment.author_avatar}
                alt={comment.author_name}
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = "none";
                }}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="w-9 h-9 rounded-full bg-slate-100 text-[#505f76] flex items-center justify-center border border-[#e2e8f0] shrink-0">
              <User className="w-4 h-4 text-[#75777c]" />
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-[#010611] text-[14px] sm:text-[15px]">
                {comment.author_name}
              </span>

              {/* Exact Prototype Badges from seo_code_guide.md */}
              {isBusiness && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0]">
                  Relay Verified
                </span>
              )}

              {isMember && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#eceef0] text-[#010611] border border-[#c5c6cc]">
                  {comment.business?.company_name || "Associate"}
                </span>
              )}

              {isPublic && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#f2f4f6] text-[#505f76] border border-[#c5c6cc]">
                  Contributor
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[#505f76] mt-0.5">
              <span>{subTitle}</span>
              <span>•</span>
              <span>{formatTimeAgo(comment.created_at)}</span>
            </div>
          </div>
        </div>

        {/* More options dropdown menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowMenu((prev) => !prev)}
            className="text-[#505f76] hover:text-[#010611] transition-colors p-1.5 rounded hover:bg-[#f2f4f6] cursor-pointer"
            title="Perspective options"
          >
            <MoreHorizontal className="w-4.5 h-4.5" />
          </button>

          {showMenu && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowMenu(false)}
              />
              <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-[#c5c6cc] rounded-lg shadow-xl z-50 py-1 text-xs divide-y divide-[#eceef0]">
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    handleCopyLink();
                  }}
                  className="w-full px-3 py-2 text-left text-[#010611] hover:bg-[#f2f4f6] flex items-center gap-2 cursor-pointer"
                >
                  <LinkIcon className="w-3.5 h-3.5 text-[#505f76]" />
                  <span>Copy link</span>
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onDeleteClick(comment.id);
                    }}
                    className="w-full px-3 py-2 text-left text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-600" />
                    <span>Delete perspective</span>
                  </button>
                )}
                {isAdmin && onEditTimeClick && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onEditTimeClick(comment);
                    }}
                    className="w-full px-3 py-2 text-left text-[#010611] hover:bg-[#f2f4f6] flex items-center gap-2 cursor-pointer font-medium"
                  >
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>Edit post time</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Body text with See more / Show less toggle */}
      <div
        className={`mt-3.5 text-[#191c1e] text-[14px] leading-relaxed break-words whitespace-pre-line ${
          isLong && !isExpanded ? "line-clamp-4" : ""
        }`}
      >
        {isReply && parentAuthorName && (
          <span className="text-[#010611] font-semibold mr-1.5">
            @{parentAuthorName}
          </span>
        )}
        {comment.content}
      </div>

      {isLong && (
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#010611] hover:text-[#505f76] transition-colors cursor-pointer select-none"
        >
          <span>{isExpanded ? "Show less" : "See more"}</span>
          {isExpanded ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#505f76]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#505f76]" />
          )}
        </button>
      )}

      {/* Actions Row: Upvote + Reply + Delete */}
      <div className="flex items-center gap-5 mt-3.5 text-[#505f76] text-[13px]">
        {/* Upvote button */}
        <button
          type="button"
          onClick={() => onUpvote(comment.id)}
          className={`inline-flex items-center gap-1.5 hover:text-[#010611] transition-colors cursor-pointer group ${
            isUpvoted ? "text-[#010611] font-semibold" : ""
          }`}
          title={isUpvoted ? "Already upvoted" : "Upvote"}
        >
          <ArrowUp
            className={`w-3.5 h-3.5 transition-transform group-hover:-translate-y-0.5 ${
              isUpvoted ? "text-[#010611] stroke-[2.5]" : "text-[#505f76]"
            }`}
          />
          <span className={isUpvoted ? "text-[#010611] font-bold" : "text-[#010611] font-medium"}>
            {comment.upvotes || 0}
          </span>
        </button>

        {/* Reply button (allow replying to both top-level comments and existing replies) */}
        <button
          type="button"
          onClick={() => onReplyClick(comment.id)}
          className="inline-flex items-center gap-1 hover:text-[#010611] transition-colors cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Reply</span>
        </button>

        {/* Direct Delete button (Visible directly to author or admin) */}
        {canDelete && (
          <button
            type="button"
            onClick={() => onDeleteClick(comment.id)}
            disabled={deletingId === comment.id}
            className="inline-flex items-center gap-1 text-[#75777c] hover:text-red-600 transition-colors cursor-pointer group"
            title="Delete perspective"
          >
            {deletingId === comment.id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-red-600" />
            ) : (
              <Trash2 className="w-3.5 h-3.5 text-[#75777c] group-hover:text-red-600" />
            )}
            <span className="text-xs group-hover:text-red-600 font-medium">Delete</span>
          </button>
        )}
      </div>

      {/* Inline Reply Composer */}
      {replyOpen && !isReply && (
        <div className="mt-3.5 bg-white rounded-lg border border-[#c5c6cc] p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-[#505f76]">
              Replying to <span className="font-semibold text-[#010611]">@{comment.author_name}</span>
            </div>
            {isAdmin && (
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-bold">
                Admin Demo Reply
              </span>
            )}
          </div>

          {/* Admin Demo Persona Selector for Replies */}
          {isAdmin && (
            <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-md space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#010611]">
                  Reply Persona
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReplyPersona((p) => ({ ...p, type: "relay_business" }))}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      replyPersona.type === "relay_business"
                        ? "bg-[#010611] text-white shadow-xs"
                        : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                    }`}
                  >
                    Verified Business
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyPersona((p) => ({ ...p, type: "general_public" }))}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      replyPersona.type === "general_public"
                        ? "bg-[#010611] text-white shadow-xs"
                        : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                    }`}
                  >
                    Community Member
                  </button>
                </div>
              </div>

              {replyPersona.type === "relay_business" ? (
                <div className="space-y-2 pt-1 border-t border-amber-500/20">
                  <div className="flex items-center gap-3 text-xs">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name={`replyBizMode-${comment.id}`}
                        checked={replyPersona.businessSelectionType === "existing"}
                        onChange={() => setReplyPersona((p) => ({ ...p, businessSelectionType: "existing" }))}
                        className="accent-slate-950"
                      />
                      <span className="font-medium text-[#010611]">Select Registered</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        name={`replyBizMode-${comment.id}`}
                        checked={replyPersona.businessSelectionType === "custom"}
                        onChange={() => setReplyPersona((p) => ({ ...p, businessSelectionType: "custom" }))}
                        className="accent-slate-950"
                      />
                      <span className="font-medium text-[#010611]">Custom Company</span>
                    </label>
                  </div>

                  {replyPersona.businessSelectionType === "existing" ? (
                    <select
                      value={replyPersona.businessId}
                      onChange={(e) => setReplyPersona((p) => ({ ...p, businessId: e.target.value }))}
                      className="w-full h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                    >
                      <option value="" disabled>-- Select Registered Business --</option>
                      {(adminBusinesses || []).map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.company_name} ({b.industry})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Company Name (e.g. Apex Corp)"
                        value={replyPersona.customCompanyName}
                        onChange={(e) => setReplyPersona((p) => ({ ...p, customCompanyName: e.target.value }))}
                        className="h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                      />
                      <input
                        type="text"
                        placeholder="Industry (e.g. Fintech)"
                        value={replyPersona.customIndustry}
                        onChange={(e) => setReplyPersona((p) => ({ ...p, customIndustry: e.target.value }))}
                        className="h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-amber-500/20">
                  <input
                    type="text"
                    placeholder="Full Name (e.g. Vikram Patel)"
                    value={replyPersona.memberName}
                    onChange={(e) => setReplyPersona((p) => ({ ...p, memberName: e.target.value }))}
                    className="h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                  />
                  <input
                    type="text"
                    placeholder="Title / Role (e.g. Lead Engineer)"
                    value={replyPersona.memberTitle}
                    onChange={(e) => setReplyPersona((p) => ({ ...p, memberTitle: e.target.value }))}
                    className="h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                  />
                </div>
              )}

              {/* Post Time / Timestamp Selector for Replies */}
              <div className="pt-2 border-t border-amber-500/20 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#010611] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    <span>Post Time (Timestamp)</span>
                  </span>
                  {replyPersona.timePreset !== "now" && (
                    <span className="text-[10px] text-amber-900 font-mono">
                      Relative: {formatTimeAgo(resolveAdminPostTime(replyPersona))}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: "Now", key: "now" },
                    { label: "30m ago", key: "30m" },
                    { label: "2h ago", key: "2h" },
                    { label: "Yesterday", key: "yesterday" },
                    { label: "3d ago", key: "3d" },
                    { label: "Custom...", key: "custom" },
                  ].map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() =>
                        setReplyPersona((p) => ({
                          ...p,
                          timePreset: preset.key as any,
                          customCreatedAt:
                            preset.key === "custom" && !p.customCreatedAt
                              ? new Date().toISOString().slice(0, 16)
                              : p.customCreatedAt,
                        }))
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        replyPersona.timePreset === preset.key
                          ? "bg-[#010611] text-white shadow-2xs"
                          : "bg-white text-[#010611] border border-[#c5c6cc] hover:bg-[#e6e8ea]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {replyPersona.timePreset === "custom" && (
                  <div className="pt-1 flex items-center gap-2">
                    <input
                      type="datetime-local"
                      value={replyPersona.customCreatedAt}
                      onChange={(e) =>
                        setReplyPersona((p) => ({ ...p, customCreatedAt: e.target.value }))
                      }
                      className="h-8 bg-white border border-[#c5c6cc] rounded px-2.5 text-xs text-[#010611] focus:outline-none focus:border-[#010611]"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          <textarea
            rows={2}
            maxLength={2000}
            value={replyContent}
            onChange={(e) => onReplyContentChange(e.target.value)}
            placeholder={`Reply to ${comment.author_name}...`}
            className="w-full bg-[#f2f4f6]/50 border border-[#c5c6cc] rounded-lg p-2.5 text-[#010611] text-xs sm:text-sm placeholder:text-[#505f76] focus:outline-none focus:border-[#010611] focus:bg-white transition-all resize-y"
          />

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-[#505f76]">Markdown supported</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onReplyClick(comment.id)}
                className="px-3 py-1 text-xs text-[#505f76] hover:text-[#010611] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onSubmitReply(isAdmin ? { ...replyPersona, enabled: true } : undefined)}
                disabled={submitting || !replyContent.trim()}
                className="px-3.5 py-1 bg-[#010611] text-white font-medium rounded-lg text-xs hover:bg-[#171f2c] transition-colors disabled:opacity-40 cursor-pointer shadow-xs"
              >
                {submitting ? "Responding..." : "Respond"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nested Replies (indented border-l-2 simulation from seo_code_guide.md) */}
      {!isReply && hasReplies && (
        <div className="mt-3.5 ml-3 sm:ml-4 pl-3 sm:pl-4 border-l-2 border-[#c5c6cc]/80 space-y-2 pt-1">
          {comment.replies?.map((reply) => (
            <PerspectiveCommentItem
              key={reply.id}
              comment={reply}
              onUpvote={onUpvote}
              isUpvoted={upvotedIds?.has(reply.id)}
              upvotedIds={upvotedIds}
              onReplyClick={() => onReplyClick(comment.id)}
              replyOpen={false}
              replyContent=""
              onReplyContentChange={() => {}}
              onSubmitReply={onSubmitReply}
              submitting={false}
              isReply={true}
              parentAuthorName={comment.author_name}
              isAdmin={isAdmin}
              isSignedIn={isSignedIn}
              currentUserId={currentUserId}
              currentUserEmail={currentUserEmail}
              currentUserBusiness={currentUserBusiness}
              currentUserName={currentUserName}
              onDeleteClick={onDeleteClick}
              deletingId={deletingId}
              adminBusinesses={adminBusinesses}
              defaultAdminPersona={defaultAdminPersona}
              onEditTimeClick={onEditTimeClick}
            />
          ))}
        </div>
      )}
    </div>
  );
}
