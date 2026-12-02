import { useEffect, useState } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { setUserProfileType } from "@/functions/communityProfile";
import { primeOnboardingStatus } from "@/lib/onboarding-query";

let isOpenState = false;
let isSwitchingToBusinessState = false;
let switchTimer: ReturnType<typeof setTimeout> | null = null;

const modalListeners = new Set<(isOpen: boolean) => void>();
const switchingListeners = new Set<(isSwitching: boolean) => void>();

export function openSwitchProfileModal() {
  isOpenState = true;
  modalListeners.forEach((listener) => listener(true));
}

export function closeSwitchProfileModal() {
  isOpenState = false;
  modalListeners.forEach((listener) => listener(false));
}

export interface BusinessSwitchParams {
  queryClient: QueryClient;
  userId?: string | null;
  navigate: (opts: { to: "/onboarding"; replace?: boolean }) => void;
}

/**
 * Dynamically migrates the authenticated user's profile_type to "business"
 * on the backend (DB + Clerk metadata), displays the full-page transition loader
 * for at least 2 seconds, syncs onboarding caches so /get-started is skipped,
 * and navigates directly to /onboarding.
 */
export async function performSwitchToBusiness({
  queryClient,
  userId,
  navigate,
}: BusinessSwitchParams): Promise<void> {
  if (isSwitchingToBusinessState) return;

  if (switchTimer) {
    clearTimeout(switchTimer);
    switchTimer = null;
  }

  let previousMode: string | null = null;
  try {
    previousMode = localStorage.getItem("relay_account_mode");
    localStorage.setItem("relay_account_mode", "business");
  } catch (_) {}

  isOpenState = false;
  modalListeners.forEach((listener) => listener(false));

  isSwitchingToBusinessState = true;
  switchingListeners.forEach((listener) => listener(true));

  const clearOverlay = () => {
    isSwitchingToBusinessState = false;
    switchingListeners.forEach((listener) => listener(false));
  };

  try {
    const [updatedUser] = await Promise.all([
      setUserProfileType({ data: { profile_type: "business" } }),
      new Promise<void>((resolve) => {
        switchTimer = setTimeout(() => {
          switchTimer = null;
          resolve();
        }, 2000);
      }),
    ]);

    await queryClient.cancelQueries({ queryKey: ["onboarding-status"] });

    const prevStatus =
      (userId ? queryClient.getQueryData<any>(["onboarding-status", userId]) : null) ||
      queryClient.getQueryData<any>(["onboarding-status"]);

    const nextStatus = {
      ...(prevStatus || {}),
      isAuthenticated: true,
      isPlatformUser: true,
      dbUserExists: true,
      hasChosenRole: true,
      profile_type: "business" as const,
      onboardingCompleted: Boolean(prevStatus?.hasBusiness),
    };

    primeOnboardingStatus(queryClient, nextStatus, userId);
    if (userId) {
      queryClient.setQueryData(["onboarding-status", userId], nextStatus);
      if (updatedUser) {
        queryClient.setQueryData(["community-profile", userId], updatedUser);
      }
    }
    queryClient.setQueryData(["onboarding-status"], nextStatus);

    navigate({ to: "/onboarding", replace: true });

    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => clearOverlay());
    } else {
      clearOverlay();
    }
  } catch (err: any) {
    if (switchTimer) {
      clearTimeout(switchTimer);
      switchTimer = null;
    }
    try {
      if (previousMode !== null) {
        localStorage.setItem("relay_account_mode", previousMode);
      } else {
        localStorage.removeItem("relay_account_mode");
      }
    } catch (_) {}

    clearOverlay();
    toast.error(err?.message || "Failed to switch to Business Profile. Please try again.");
  }
}

export function useSwitchProfileModalState() {
  const [isOpen, setIsOpen] = useState(isOpenState);
  const [isSwitchingToBusiness, setIsSwitchingToBusiness] = useState(isSwitchingToBusinessState);

  useEffect(() => {
    const modalHandler = (state: boolean) => setIsOpen(state);
    const switchingHandler = (state: boolean) => setIsSwitchingToBusiness(state);
    modalListeners.add(modalHandler);
    switchingListeners.add(switchingHandler);
    return () => {
      modalListeners.delete(modalHandler);
      switchingListeners.delete(switchingHandler);
    };
  }, []);

  return {
    isOpen,
    isSwitchingToBusiness,
    openModal: openSwitchProfileModal,
    closeModal: closeSwitchProfileModal,
    setIsOpen: (val: boolean) => {
      if (val) openSwitchProfileModal();
      else closeSwitchProfileModal();
    },
  };
}
