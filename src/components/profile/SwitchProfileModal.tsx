import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "@clerk/tanstack-react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Building2,
  Users,
  ArrowRight,
  Clock,
  CheckCircle2,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import {
  Modal,
  ExecutiveAlertBanner,
  Card,
  CardTitle,
  CardDescription,
  CardFooter,
  Button,
} from "@/design-system";
import { checkOnboardingStatus } from "@/functions/checkOnboardingStatus";
import { getMyAssociationStatus } from "@/functions/association";
import { openBusinessAssociationModal } from "@/lib/association-modal-store";
import {
  performSwitchToBusiness,
  useSwitchProfileModalState,
} from "@/lib/switch-profile-modal-store";
import { LegalAcknowledgementModal } from "@/components/LegalAcknowledgementModal";
import { toast } from "sonner";

export function SwitchProfileModal() {
  const { isSignedIn, isLoaded, userId } = useAuth();
  const { isOpen, isSwitchingToBusiness, closeModal, setIsOpen } = useSwitchProfileModalState();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [loaderStep, setLoaderStep] = useState<0 | 1>(0);

  useEffect(() => {
    if (!isSwitchingToBusiness) {
      setLoaderStep(0);
      return;
    }
    const stepTimer = setTimeout(() => {
      setLoaderStep(1);
    }, 950);
    return () => clearTimeout(stepTimer);
  }, [isSwitchingToBusiness]);

  // 1. Fetch onboarding / business status
  const { data: onboardingData } = useQuery({
    queryKey: ["onboarding-status", userId],
    queryFn: async () => {
      if (!isSignedIn) return null;
      return await checkOnboardingStatus();
    },
    enabled: Boolean(isLoaded && isSignedIn && isOpen),
    staleTime: 1000 * 60,
  });

  // 2. Fetch association status
  const { data: associationData } = useQuery({
    queryKey: ["my-association-status"],
    queryFn: async () => {
      if (!isSignedIn) return null;
      return await getMyAssociationStatus();
    },
    enabled: Boolean(isLoaded && isSignedIn && isOpen),
    staleTime: 1000 * 30,
  });

  const business = onboardingData?.business;
  const hasOwnedBusiness = Boolean(onboardingData?.hasBusiness || business);
  const isBusinessProfile = Boolean(
    hasOwnedBusiness || onboardingData?.profile_type === "business",
  );

  const checkAckStatus = () => {
    try {
      const localAck = localStorage.getItem("relay.legal_ack_accepted.v1");
      if (localAck) return true;
    } catch (_) {}
    return Boolean(onboardingData?.legalAckAccepted);
  };

  const launchBusinessSwitch = () => {
    void performSwitchToBusiness({
      queryClient,
      userId,
      navigate: ({ to, replace }) => navigate({ to, replace }),
    });
  };

  const handleSwitchToBusiness = () => {
    if (isBusinessProfile) {
      toast.info("Your account is already configured as a Business Profile.");
      closeModal();
      return;
    }

    if (!checkAckStatus()) {
      setIsLegalModalOpen(true);
      return;
    }

    launchBusinessSwitch();
  };

  const handleLegalAgreed = () => {
    setIsLegalModalOpen(false);
    launchBusinessSwitch();
  };

  return (
    <>
      <Modal
        open={isOpen}
        onOpenChange={setIsOpen}
        maxWidth="max-w-xl"
        className="max-h-[92dvh] sm:max-h-[88vh]"
        title={
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#010611] text-white flex items-center justify-center shrink-0">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <span className="font-bold text-[#010611] text-base font-display">Switch Profile</span>
          </div>
        }
        description={
          isBusinessProfile
            ? "Your account is configured as a Business Profile."
            : "Upgrade to a verified business entity or link with an existing organization."
        }
      >
        <div className="space-y-4 pt-1 font-sans text-left">
          {isBusinessProfile ? (
            <div className="space-y-4">
              <ExecutiveAlertBanner
                variant="info"
                title="Verified Business Account Active"
                badgeText="Business Mode"
                description={
                  <span>
                    Business profiles operate as primary entity accounts and cannot switch back to a Community Member profile. Your Insights discussions and business dealroom stay unified under this entity.
                  </span>
                }
                className="p-3.5 rounded-xl border border-slate-200"
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => closeModal()}
                  className="text-xs font-semibold cursor-pointer"
                >
                  Close
                </Button>
                <Button
                  type="button"
                  variant="monochrome"
                  size="sm"
                  onClick={() => {
                    closeModal();
                    navigate({ to: hasOwnedBusiness ? "/business-profile" : "/onboarding" });
                  }}
                  className="text-xs font-semibold gap-1.5 cursor-pointer"
                >
                  <span>{hasOwnedBusiness ? "Go to Business Profile" : "Complete Business Setup"}</span>
                  <ArrowRight className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Warning State Banner: Policy Transition Guarantee */}
              <ExecutiveAlertBanner
                variant="warning"
                title="Profile Transition Guarantee"
                badgeText="Zero Downtime"
                description={
                  <span>
                    If you switch to a Business Profile, your account will only convert after your verification is approved. Until then, your{" "}
                    <strong className="underline decoration-amber-400 font-semibold underline-offset-2">
                      Community Profile remains 100% active
                    </strong>{" "}
                    (zero downtime guarantee).
                  </span>
                }
                className="p-3.5 rounded-xl border border-amber-200"
              />

              {/* 2 Options Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Option 1: Upgrade / Switch to Business Profile */}
                <Card
                  variant="hover"
                  radius="lg"
                  className="p-4 flex flex-col justify-between gap-3 group border-2 border-slate-200 hover:border-black transition-all bg-white"
                >
                  <div className="space-y-2">
                    <div className="w-8 h-8 rounded-lg bg-[#f2f4f6] text-[#010611] flex items-center justify-center group-hover:bg-[#010611] group-hover:text-white transition-colors">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <CardTitle className="text-xs font-bold text-[#010611]">
                      Switch to Business Profile
                    </CardTitle>
                    <CardDescription className="text-[11px] text-[#505f76] leading-relaxed">
                      Register your company as a primary verified business entity (KYB validation required).
                    </CardDescription>
                  </div>
                  <CardFooter className="p-0 border-t-0 pt-1">
                    <Button
                      type="button"
                      variant="monochrome"
                      size="sm"
                      onClick={handleSwitchToBusiness}
                      className="w-full h-8 text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <span>Setup Business (KYB)</span>
                      <ArrowRight className="w-3 h-3" />
                    </Button>
                  </CardFooter>
                </Card>

                {/* Option 2: Associate with a Verified Business */}
                <Card
                  variant="hover"
                  radius="lg"
                  className="p-4 flex flex-col justify-between gap-3 group border-2 border-slate-200 hover:border-black transition-all bg-white"
                >
                  <div className="space-y-2">
                    <div className="w-8 h-8 rounded-lg bg-[#f2f4f6] text-[#010611] flex items-center justify-center group-hover:bg-[#010611] group-hover:text-white transition-colors">
                      <Users className="w-4 h-4" />
                    </div>
                    <CardTitle className="text-xs font-bold text-[#010611]">
                      Associate with a Business
                    </CardTitle>
                    <CardDescription className="text-[11px] text-[#505f76] leading-relaxed">
                      Link your account with an existing verified company or join an organization team.
                    </CardDescription>
                  </div>
                  <CardFooter className="p-0 border-t-0 pt-1">
                    {associationData?.status === "pending" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          closeModal();
                          openBusinessAssociationModal();
                        }}
                        className="w-full h-8 text-xs font-semibold gap-1.5 cursor-pointer border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                      >
                        <Clock className="w-3.5 h-3.5 text-amber-700" />
                        <span>Pending: {associationData.business.company_name} (Edit)</span>
                      </Button>
                    ) : associationData?.status === "approved" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled
                        className="w-full h-8 text-xs font-semibold gap-1.5 border-emerald-300 bg-emerald-50 text-emerald-950 cursor-default"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Associated: {associationData.business.company_name}</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          closeModal();
                          openBusinessAssociationModal();
                        }}
                        className="w-full h-8 text-xs font-semibold gap-1.5 cursor-pointer border-slate-300 text-[#010611] hover:bg-slate-50"
                      >
                        <span>Request Association</span>
                        <ArrowRight className="w-3 h-3" />
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Legal Acknowledgement Modal: Must be explicitly agreed to before switching */}
      <LegalAcknowledgementModal
        open={isLegalModalOpen}
        onOpenChange={(open) => setIsLegalModalOpen(open)}
        onAgree={handleLegalAgreed}
      />

      {/* Full-Page 2-Second Business Switch Loader Overlay */}
      {isSwitchingToBusiness && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[200] bg-white/95 backdrop-blur-md flex flex-col items-center justify-center p-6 font-sans animate-in fade-in duration-200"
        >
          <div className="max-w-md w-full text-center space-y-6">
            <div className="relative mx-auto w-16 h-16 rounded-2xl bg-[#0F172A] text-white flex items-center justify-center shadow-lg">
              <Building2 className="w-7 h-7" />
              <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-white border border-[#E2E8F0] shadow-sm flex items-center justify-center">
                <Loader2 className="w-4 h-4 text-[#0F172A] animate-spin" />
              </div>
            </div>

            <div className="space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#64748B] font-bold">
                Business Onboarding Transition
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] tracking-tight">
                Preparing Your Business Profile
              </h2>
              <p className="text-sm text-[#475569] leading-relaxed min-h-[2.75rem] flex items-center justify-center">
                {loaderStep === 0
                  ? "Securing your contributor history, discussions, and profile identity..."
                  : "Setting up your Verified Business (KYB) onboarding workspace..."}
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0F172A] rounded-full transition-all duration-1000 ease-out"
                  style={{ width: loaderStep === 0 ? "52%" : "96%" }}
                />
              </div>

              <div className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                <span>Zero downtime — your contributor activity remains safely preserved.</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
