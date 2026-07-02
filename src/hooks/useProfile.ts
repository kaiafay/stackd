"use client";

import { useState, useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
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
  onUnauthenticatedRef.current = onUnauthenticated;
  onMissingProfileRef.current = onMissingProfile;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [theme, setTheme] = useState<Theme>("default");
  const [showSocialIcons, setShowSocialIcons] = useState(false);
  const supabaseRef = useRef(createClient());
  const supabase = supabaseRef.current;

  useEffect(() => {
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

    // Initial auth check.
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) {
        onUnauthenticatedRef.current();
      } else {
        fetchProfile();
      }
    });

    // Also re-fetch when the session changes mid-session (fixes empty-deps race).
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session?.user) {
        setProfile(null);
        onUnauthenticatedRef.current();
      } else if (event === "SIGNED_IN" && session.user) {
        fetchProfile();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    profile,
    setProfile,
    profileError,
    theme,
    showSocialIcons,
    handleThemeChange,
    handleToggleSocialIcons,
  };
}
