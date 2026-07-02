"use client";

import { useState, useRef } from "react";
import { fetchJson } from "@/lib/client-api";
import type { Profile } from "@/types";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type AvatarUploadResponse = {
  avatar: {
    url: string;
    pathname: string;
    contentType: string;
  };
};

async function uploadAvatar(file: File): Promise<{
  url?: string;
  error?: string;
}> {
  const formData = new FormData();
  formData.append("file", file);

  try {
    const response = await fetch("/api/dashboard/avatar", {
      method: "POST",
      body: formData,
    });
    const payload = (await response.json()) as
      | AvatarUploadResponse
      | { error?: string; message?: string };

    if (!response.ok) {
      return {
        error:
          "message" in payload && payload.message
            ? payload.message
            : "Avatar upload failed.",
      };
    }

    if (!("avatar" in payload) || !payload.avatar.url) {
      return { error: "Avatar upload failed." };
    }

    return { url: payload.avatar.url };
  } catch {
    return { error: "Avatar upload failed." };
  }
}

async function deleteAvatar(url: string): Promise<void> {
  try {
    await fetch("/api/dashboard/avatar", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
  } catch {
    // Cleanup is best-effort; a stale Blob is preferable to breaking the saved avatar.
  }
}

export function useAvatarUpload(
  profile: Profile,
  onSave: (updated: { avatar_url: string }) => void,
) {
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url ?? "");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError("");
    const previousAvatarUrl = avatarUrl || profile.avatar_url;

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setError("Only JPEG, PNG, and WebP images are allowed.");
      e.target.value = "";
      setUploading(false);
      return;
    }

    if (file.size <= 0) {
      setError("Choose an image to upload.");
      e.target.value = "";
      setUploading(false);
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setError("Avatar must be 2 MB or smaller.");
      e.target.value = "";
      setUploading(false);
      return;
    }

    const uploadResult = await uploadAvatar(file);
    if (!uploadResult.url) {
      setError(uploadResult.error ?? "Avatar upload failed.");
      e.target.value = "";
      setUploading(false);
      return;
    }

    const profileResult = await fetchJson<{ profile: Profile }>("/api/dashboard/profile", {
      method: "PATCH",
      body: { avatar_url: uploadResult.url },
    });
    if (profileResult.error) {
      await deleteAvatar(uploadResult.url);
      setError(profileResult.error.message);
      e.target.value = "";
      setUploading(false);
      return;
    }

    setAvatarUrl(uploadResult.url);
    onSave({ avatar_url: uploadResult.url });
    e.target.value = "";
    setUploading(false);

    if (previousAvatarUrl && previousAvatarUrl !== uploadResult.url) {
      void deleteAvatar(previousAvatarUrl);
    }
  }

  return { avatarUrl, uploading, error, fileInputRef, handleFileChange };
}
