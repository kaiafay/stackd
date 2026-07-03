"use client";

import { Suspense, useState } from "react";
import { useSignIn, useSignUp } from "@clerk/nextjs/legacy";
import { isClerkAPIResponseError } from "@clerk/nextjs/errors";
import { useSearchParams, useRouter } from "next/navigation";
import { getBrowserSiteOrigin } from "@/lib/site-url";

const MIN_PASSWORD_LENGTH = 8;

const URL_ERROR_MESSAGES: Record<string, string> = {
  profile_creation_failed:
    "We had trouble setting up your account. Please try signing in again.",
  auth: "Something went wrong signing you in. Please try again.",
  oauth: "Sign-in was cancelled or failed. Please try again.",
};

/** Friendly copy for common Clerk auth error strings (substring match). */
function mapAuthErrorMessage(message: string): string {
  const m = message.toLowerCase();
  if (
    m.includes("invalid password") ||
    m.includes("incorrect password") ||
    m.includes("couldn't find your account")
  ) {
    return "Invalid email or password.";
  }
  if (m.includes("verification") || m.includes("verify")) {
    return "Check your email and enter the verification code to continue.";
  }
  if (
    m.includes("already exists") ||
    m.includes("already been taken") ||
    m.includes("identifier")
  ) {
    return "An account with this email already exists. Sign in instead.";
  }
  if (
    m.includes("password") &&
    (m.includes("at least") || m.includes("least"))
  ) {
    return "Password does not meet the minimum length or strength.";
  }
  if (m.includes("weak") && m.includes("password")) {
    return "Password is too weak. Try a longer, more varied password.";
  }
  return message;
}

function getAuthErrorMessage(error: unknown): string {
  if (isClerkAPIResponseError(error)) {
    const message = error.errors[0]?.longMessage ?? error.errors[0]?.message;
    if (message) return mapAuthErrorMessage(message);
  }
  if (error instanceof Error) {
    return mapAuthErrorMessage(error.message);
  }
  return "Something went wrong. Please try again.";
}

function LoginErrorMessage() {
  const searchParams = useSearchParams();
  const urlError = searchParams.get("error");
  if (!urlError) return null;
  const message =
    URL_ERROR_MESSAGES[urlError] ?? "Something went wrong. Please try again.";
  return (
    <p
      style={{
        fontSize: "13px",
        color: "var(--error)",
        marginTop: "16px",
        lineHeight: 1.5,
      }}
    >
      {message}
    </p>
  );
}

type AuthTab = "sign-in" | "sign-up";

function LoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    isLoaded: signInLoaded,
    signIn,
    setActive: setSignInActive,
  } = useSignIn();
  const {
    isLoaded: signUpLoaded,
    signUp,
    setActive: setSignUpActive,
  } = useSignUp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const authTab: AuthTab =
    searchParams.get("tab") === "sign-up" ? "sign-up" : "sign-in";

  function replaceLoginQuery(mutate: (p: URLSearchParams) => void) {
    const p = new URLSearchParams(searchParams.toString());
    mutate(p);
    const q = p.toString();
    router.replace(q ? `/login?${q}` : "/login");
  }

  const [signUpNeedsVerification, setSignUpNeedsVerification] =
    useState(false);
  const [loading, setLoading] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");

  async function signInWithGoogle() {
    if (
      !signInLoaded ||
      !signUpLoaded ||
      !signIn ||
      !signUp
    ) {
      return;
    }
    setGoogleLoading(true);
    setError("");
    try {
      const redirectParams = {
        strategy: "oauth_google",
        redirectUrl: `${getBrowserSiteOrigin()}/sso-callback`,
        redirectUrlComplete: authTab === "sign-up" ? "/onboarding" : "/dashboard",
      } as const;
      if (authTab === "sign-up") {
        await signUp.authenticateWithRedirect(redirectParams);
      } else {
        await signIn.authenticateWithRedirect(redirectParams);
      }
    } catch (error) {
      setError(getAuthErrorMessage(error));
      setGoogleLoading(false);
    }
  }

  async function handlePasswordSignIn() {
    if (!signInLoaded || !signIn || !setSignInActive) return;
    setPasswordLoading(true);
    setError("");
    try {
      const result = await signIn.create({
        strategy: "password",
        identifier: email,
        password,
      });
      if (result.status === "complete" && result.createdSessionId) {
        await setSignInActive({ session: result.createdSessionId });
        router.replace("/dashboard");
        return;
      }
      setError("Complete the remaining sign-in step to continue.");
    } catch (error) {
      setError(getAuthErrorMessage(error));
    } finally {
      setPasswordLoading(false);
    }
  }

  async function handleSignUp() {
    if (!signUpLoaded || !signUp || !setSignUpActive) return;
    setPasswordLoading(true);
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      setPasswordLoading(false);
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      setPasswordLoading(false);
      return;
    }
    try {
      const result = await signUp.create({
        emailAddress: email,
        password,
      });

      if (result.status === "complete" && result.createdSessionId) {
        await setSignUpActive({ session: result.createdSessionId });
        router.replace("/onboarding");
        return;
      }

      if (result.unverifiedFields.includes("email_address")) {
        await result.prepareEmailAddressVerification({ strategy: "email_code" });
        setSignUpNeedsVerification(true);
        return;
      }

      setError("Complete the remaining sign-up step to continue.");
    } catch (error) {
      setError(getAuthErrorMessage(error));
    } finally {
      setPasswordLoading(false);
    }
  }

  async function handleVerificationCode() {
    if (!signUpLoaded || !signUp || !setSignUpActive) return;
    setLoading(true);
    setError("");
    try {
      const result = await signUp.attemptEmailAddressVerification({
        code: verificationCode,
      });
      if (result.status === "complete" && result.createdSessionId) {
        await setSignUpActive({ session: result.createdSessionId });
        router.replace("/onboarding");
        return;
      }
      setError("Enter the verification code from your email.");
    } catch (error) {
      setError(getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function resendVerificationCode() {
    if (!signUpLoaded || !signUp) return;
    setLoading(true);
    setError("");
    try {
      await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
    } catch (error) {
      setError(getAuthErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  const oauthBusy = googleLoading;
  const otpBusy = loading;
  const pwBusy = passwordLoading;
  const clerkLoading = !signInLoaded || !signUpLoaded;
  const formBusy = oauthBusy || otpBusy || pwBusy || clerkLoading;

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "48px 24px",
        backgroundColor: "var(--bg)",
      }}
    >
      <div style={{ width: "100%", maxWidth: "380px" }}>
        <h1
          style={{
            fontSize: "32px",
            fontWeight: 600,
            letterSpacing: "-0.5px",
            marginBottom: "28px",
            color: "var(--text)",
          }}
        >
          stackd
        </h1>

        {signUpNeedsVerification ? (
          <>
            <p
              style={{
                fontSize: "14px",
                color: "var(--muted)",
                lineHeight: 1.6,
                marginBottom: "16px",
              }}
            >
              Check your email — we sent a verification code to{" "}
              <span style={{ color: "var(--text)", fontWeight: 500 }}>
                {email}
              </span>
              .
            </p>
            <input
              type="text"
              name="verification-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="Verification code"
              value={verificationCode}
              onChange={(e) => setVerificationCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !formBusy && verificationCode) {
                  e.preventDefault();
                  void handleVerificationCode();
                }
              }}
              disabled={formBusy}
              style={{
                width: "100%",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--divider)",
                borderRadius: "4px",
                padding: "10px 14px",
                fontSize: "14px",
                fontFamily: "Metropolis, sans-serif",
                color: "var(--text)",
                outline: "none",
                marginBottom: "12px",
                opacity: formBusy ? 0.6 : 1,
              }}
            />
            {error && (
              <p
                style={{
                  fontSize: "12px",
                  color: "var(--error)",
                  marginBottom: "12px",
                }}
              >
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void handleVerificationCode()}
              disabled={formBusy || !verificationCode}
              aria-busy={otpBusy}
              style={{
                width: "100%",
                backgroundColor: "var(--accent)",
                color: "var(--bg)",
                border: "none",
                borderRadius: "4px",
                padding: "11px",
                fontSize: "14px",
                fontWeight: 500,
                fontFamily: "Metropolis, sans-serif",
                cursor: formBusy || !verificationCode ? "not-allowed" : "pointer",
                opacity: formBusy || !verificationCode ? 0.6 : 1,
                marginBottom: "12px",
              }}
            >
              {otpBusy ? "Verifying…" : "Verify email"}
            </button>
            <button
              type="button"
              onClick={() => void resendVerificationCode()}
              disabled={formBusy}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                fontSize: "12px",
                fontFamily: "Metropolis, sans-serif",
                color: "var(--accent)",
                cursor: formBusy ? "not-allowed" : "pointer",
                textDecoration: "underline",
                textUnderlineOffset: "2px",
              }}
            >
              Send a new code
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={formBusy}
              aria-busy={oauthBusy}
              aria-disabled={formBusy}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "10px",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                border: "1px solid var(--divider)",
                borderRadius: "4px",
                padding: "11px 14px",
                fontSize: "14px",
                fontWeight: 500,
                fontFamily: "Metropolis, sans-serif",
                cursor: formBusy ? "not-allowed" : "pointer",
                opacity: formBusy ? 0.6 : 1,
              }}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden
                focusable="false"
              >
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              {oauthBusy ? "Redirecting…" : "Continue with Google"}
            </button>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                margin: "20px 0",
              }}
            >
              <div
                style={{
                  flex: 1,
                  height: "1px",
                  backgroundColor: "var(--divider)",
                }}
              />
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 500,
                  color: "var(--muted)",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                }}
              >
                or
              </span>
              <div
                style={{
                  flex: 1,
                  height: "1px",
                  backgroundColor: "var(--divider)",
                }}
              />
            </div>

            <div
              role="tablist"
              aria-label="Sign in or sign up"
              style={{
                display: "flex",
                marginBottom: "16px",
                border: "1px solid var(--divider)",
                borderRadius: "4px",
                overflow: "hidden",
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "sign-in"}
                id="tab-sign-in"
                aria-controls="auth-panel"
                onClick={() => {
                  replaceLoginQuery((p) => {
                    p.delete("tab");
                  });
                  setError("");
                }}
                disabled={formBusy}
                style={{
                  flex: 1,
                  padding: "10px 12px",
                  fontSize: "14px",
                  fontWeight: authTab === "sign-in" ? 600 : 500,
                  fontFamily: "Metropolis, sans-serif",
                  border: "none",
                  borderRight: "1px solid var(--divider)",
                  cursor: formBusy ? "not-allowed" : "pointer",
                  backgroundColor:
                    authTab === "sign-in" ? "var(--surface)" : "var(--bg)",
                  color: "var(--text)",
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === "sign-up"}
                id="tab-sign-up"
                aria-controls="auth-panel"
                onClick={() => {
                  replaceLoginQuery((p) => {
                    p.set("tab", "sign-up");
                  });
                  setError("");
                  setConfirmPassword("");
                }}
                disabled={formBusy}
                style={{
                  flex: 1,
                  padding: "10px 12px",
                  fontSize: "14px",
                  fontWeight: authTab === "sign-up" ? 600 : 500,
                  fontFamily: "Metropolis, sans-serif",
                  border: "none",
                  cursor: formBusy ? "not-allowed" : "pointer",
                  backgroundColor:
                    authTab === "sign-up" ? "var(--surface)" : "var(--bg)",
                  color: "var(--text)",
                }}
              >
                Sign up
              </button>
            </div>

            <div
              id="auth-panel"
              role="tabpanel"
              aria-labelledby={
                authTab === "sign-in" ? "tab-sign-in" : "tab-sign-up"
              }
            >
              {authTab === "sign-in" ? (
                <>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !formBusy && email && password) {
                        e.preventDefault();
                        void handlePasswordSignIn();
                      }
                    }}
                    disabled={formBusy}
                    style={{
                      width: "100%",
                      backgroundColor: "var(--surface)",
                      border: "1px solid var(--divider)",
                      borderRadius: "4px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      fontFamily: "Metropolis, sans-serif",
                      color: "var(--text)",
                      outline: "none",
                      marginBottom: "12px",
                      opacity: formBusy ? 0.6 : 1,
                    }}
                  />
                  <input
                    type="password"
                    name="password"
                    autoComplete="current-password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !formBusy && email && password) {
                        e.preventDefault();
                        void handlePasswordSignIn();
                      }
                    }}
                    disabled={formBusy}
                    style={{
                      width: "100%",
                      backgroundColor: "var(--surface)",
                      border: "1px solid var(--divider)",
                      borderRadius: "4px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      fontFamily: "Metropolis, sans-serif",
                      color: "var(--text)",
                      outline: "none",
                      marginBottom: "10px",
                      opacity: formBusy ? 0.6 : 1,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => replaceLoginQuery((p) => p.set("tab", "sign-up"))}
                    disabled={formBusy}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      marginBottom: "12px",
                      fontSize: "12px",
                      fontFamily: "Metropolis, sans-serif",
                      color: "var(--accent)",
                      cursor: formBusy ? "not-allowed" : "pointer",
                      textDecoration: "underline",
                      textUnderlineOffset: "2px",
                    }}
                  >
                    Need an account? Sign up
                  </button>
                </>
              ) : (
                <>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={formBusy}
                    style={{
                      width: "100%",
                      backgroundColor: "var(--surface)",
                      border: "1px solid var(--divider)",
                      borderRadius: "4px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      fontFamily: "Metropolis, sans-serif",
                      color: "var(--text)",
                      outline: "none",
                      marginBottom: "12px",
                      opacity: formBusy ? 0.6 : 1,
                    }}
                  />
                  <input
                    type="password"
                    name="new-password"
                    autoComplete="new-password"
                    placeholder={`Password (at least ${MIN_PASSWORD_LENGTH} characters)`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={formBusy}
                    style={{
                      width: "100%",
                      backgroundColor: "var(--surface)",
                      border: "1px solid var(--divider)",
                      borderRadius: "4px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      fontFamily: "Metropolis, sans-serif",
                      color: "var(--text)",
                      outline: "none",
                      marginBottom: "12px",
                      opacity: formBusy ? 0.6 : 1,
                    }}
                  />
                  <input
                    type="password"
                    name="confirm-password"
                    autoComplete="new-password"
                    placeholder="Confirm password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !formBusy &&
                        email &&
                        password &&
                        confirmPassword
                      ) {
                        e.preventDefault();
                        void handleSignUp();
                      }
                    }}
                    disabled={formBusy}
                    style={{
                      width: "100%",
                      backgroundColor: "var(--surface)",
                      border: "1px solid var(--divider)",
                      borderRadius: "4px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      fontFamily: "Metropolis, sans-serif",
                      color: "var(--text)",
                      outline: "none",
                      marginBottom: "12px",
                      opacity: formBusy ? 0.6 : 1,
                    }}
                  />
                </>
              )}
            </div>

            {error && (
              <p
                style={{
                  fontSize: "12px",
                  color: "var(--error)",
                  marginBottom: "12px",
                }}
              >
                {error}
              </p>
            )}

            {authTab === "sign-in" ? (
              <button
                type="button"
                onClick={() => void handlePasswordSignIn()}
                disabled={pwBusy || oauthBusy || otpBusy || !email || !password}
                aria-busy={pwBusy}
                aria-disabled={
                  pwBusy || oauthBusy || otpBusy || !email || !password
                }
                style={{
                  width: "100%",
                  backgroundColor: "var(--accent)",
                  color: "var(--bg)",
                  border: "none",
                  borderRadius: "4px",
                  padding: "11px",
                  fontSize: "14px",
                  fontWeight: 500,
                  fontFamily: "Metropolis, sans-serif",
                  cursor:
                    pwBusy || oauthBusy || otpBusy || !email || !password
                      ? "not-allowed"
                      : "pointer",
                  opacity:
                    pwBusy || oauthBusy || otpBusy || !email || !password
                      ? 0.6
                      : 1,
                }}
              >
                {pwBusy ? "Signing in…" : "Sign in"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignUp()}
                disabled={
                  pwBusy ||
                  oauthBusy ||
                  otpBusy ||
                  !email ||
                  !password ||
                  !confirmPassword
                }
                aria-busy={pwBusy}
                aria-disabled={
                  pwBusy ||
                  oauthBusy ||
                  otpBusy ||
                  !email ||
                  !password ||
                  !confirmPassword
                }
                style={{
                  width: "100%",
                  backgroundColor: "var(--accent)",
                  color: "var(--bg)",
                  border: "none",
                  borderRadius: "4px",
                  padding: "11px",
                  fontSize: "14px",
                  fontWeight: 500,
                  fontFamily: "Metropolis, sans-serif",
                  cursor:
                    pwBusy ||
                    oauthBusy ||
                    otpBusy ||
                    !email ||
                    !password ||
                    !confirmPassword
                      ? "not-allowed"
                      : "pointer",
                  opacity:
                    pwBusy ||
                    oauthBusy ||
                    otpBusy ||
                    !email ||
                    !password ||
                    !confirmPassword
                      ? 0.6
                      : 1,
                }}
              >
                {pwBusy ? "Creating account…" : "Create account"}
              </button>
            )}

            <Suspense fallback={null}>
              <LoginErrorMessage />
            </Suspense>
          </>
        )}
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}
