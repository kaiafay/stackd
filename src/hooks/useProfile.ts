"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { fetchJson } from "@/lib/client-api";
import { isValidTheme } from "@/types";
import type { Profile, Theme } from "@/types";

function applyTheme(theme: Theme) {
  if (theme === "default") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", theme);
  }
  localStorage.setItem("stackd-theme", theme);
}

export type UseProfileOptions = {
  onUnauthenticated: () => void;
  onMissingProfile: () => void;
};

export function useProfile({
  onUnauthenticated,
  onMissingProfile,
}: UseProfileOptions) {
  const onUnauthenticatedRef = useRef(onUnauthenticated);
  const onMissingProfileRef = useRef(onMissingProfile);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [theme, setTheme] = useState<Theme>("default");
  const [showSocialIcons, setShowSocialIcons] = useState(false);
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated;
    onMissingProfileRef.current = onMissingProfile;
  }, [onUnauthenticated, onMissingProfile]);

  useEffect(() => {
    if (!isLoaded) return;

    async function fetchProfile() {
      try {
        const result = await fetchJson<{ profile: Profile }>("/api/dashboard/profile");
        if (result.data) {
          const data = result.data.profile;
          setProfileError(false);
          setProfile(data);
          const t: Theme = isValidTheme(data.theme) ? data.theme : "default";
          setTheme(t);
          setShowSocialIcons(data.show_social_icons ?? false);
          applyTheme(t);
        } else {
          if (result.error.code === "missing_profile") {
            onMissingProfileRef.current();
          } else if (result.error.code === "unauthenticated") {
            onUnauthenticatedRef.current();
          } else {
            setProfileError(true);
          }
        }
      } catch {
        // Real DB / network error — surface the same error state so the
        // user sees a message rather than an infinite spinner.
        setProfileError(true);
      }
    }

    if (!isSignedIn) {
      onUnauthenticatedRef.current();
      return;
    }

    void fetchProfile();
  }, [isLoaded, isSignedIn]);

  async function handleThemeChange(newTheme: Theme) {
    if (!profile) return;
    const prevTheme = theme;
    const prevProfile = profile;
    setTheme(newTheme);
    applyTheme(newTheme);
    const result = await fetchJson<{ profile: Profile }>("/api/dashboard/profile", {
      method: "PATCH",
      body: { theme: newTheme },
    });
    if (result.error) {
      // Rollback optimistic update on failure.
      setTheme(prevTheme);
      applyTheme(prevTheme);
      setProfile(prevProfile);
    } else {
      setProfile(result.data.profile);
    }
  }

  async function handleToggleSocialIcons() {
    if (!profile) return;
    const next = !showSocialIcons;
    const prevShowSocialIcons = showSocialIcons;
    const prevProfile = profile;
    setShowSocialIcons(next);
    setProfile((prev) => (prev ? { ...prev, show_social_icons: next } : prev));
    const result = await fetchJson<{ profile: Profile }>("/api/dashboard/profile", {
      method: "PATCH",
      body: { show_social_icons: next },
    });
    if (result.error) {
      // Rollback optimistic updates on failure.
      setShowSocialIcons(prevShowSocialIcons);
      setProfile(prevProfile);
    } else {
      setProfile(result.data.profile);
    }
  }

  return {
    profile: isLoaded && isSignedIn ? profile : null,
    setProfile,
    profileError,
    theme,
    showSocialIcons,
    handleThemeChange,
    handleToggleSocialIcons,
  };
}
