import { useState } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Brand, Preferences, type PreferencesProps } from "./Brand";
import { api } from "../api/client";
import { tr } from "../i18n";
import type { AuthState } from "../types";

// Contours are drawn locally, so the sign-in page also works on an isolated LAN.
function Landscape() {
  return (
    <svg className="landscape" viewBox="0 0 760 940" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#0d2051" />
          <stop offset=".48" stopColor="#2555c9" />
          <stop offset=".75" stopColor="#8fb5fd" />
          <stop offset="1" stopColor="#3867eb" />
        </linearGradient>
        <radialGradient id="haze">
          <stop stopColor="#e4efff" stopOpacity=".84" />
          <stop offset="1" stopColor="#c5e0ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="760" height="940" fill="url(#sky)" />
      <g className="sunrise">
        <ellipse cx="530" cy="500" rx="480" ry="315" fill="url(#haze)" />
        <circle cx="530" cy="404" r="51" fill="#eff6ff" />
      </g>
      {Array.from({ length: 72 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 821) % 751}
          cy={(i * i * 577) % 365}
          r={(i % 3) * 0.38 + 0.45}
          fill="#ffffff"
          opacity=".55"
        />
      ))}
      {[
        "M-50 525 Q180 285 400 483 T850 422",
        "M-50 515 Q140 702 361 521 T850 531",
        "M-50 553 Q180 459 389 621 T850 543",
        "M-50 613 Q180 853 418 644 T850 642",
        "M-50 699 Q141 582 417 758 T850 661",
        "M-50 837 Q105 966 399 803 T850 805",
      ].map((d, i) => (
        <g key={d} className="ridge" style={{ animationDelay: `${i * 65}ms` }}>
          <path
            d={d + " V950 H-50 Z"}
            fill={["#80a6f5", "#517fef", "#2856cc", "#1e45ad", "#112e80", "#091e56"][i]}
          />
          {Array.from({ length: 32 }, (_, j) => (
            <path
              key={j}
              d={d}
              transform={"translate(0 " + (j * 5 + j * j * 0.1) + ")"}
              stroke="#d7eaff"
              fill="none"
              opacity={0.38 - j * 0.011}
              strokeWidth=".8"
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

interface Props extends PreferencesProps {
  auth: AuthState;
  onAuthenticated: () => void;
}

export function AuthGate({ auth, onAuthenticated, ...preferences }: Props) {
  const setup = auth.setup_required;
  const [username, setUsername] = useState(setup ? "mist" : "");
  const [password, setPassword] = useState("");
  const [temporary, setTemporary] = useState("");
  const [code, setCode] = useState("");
  const [repeat, setRepeat] = useState("");
  const changing = !!temporary;
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (changing) {
        if (password !== repeat) {
          setError("Passwords do not match");
          return;
        }
        await api.firstPassword(username.trim(), temporary, code.trim(), password);
      } else if (setup) {
        await api.authSetup(username.trim(), password);
      } else if ((await api.authLogin(username.trim(), password)).change_required) {
        setTemporary(password);
        setPassword("");
        setVisible(false);
        return;
      }
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };
  return (
    <main className="login">
      <section className="art">
        <Landscape />
        <Brand />
      </section>
      <section className="login-area">
        <header>
          <Brand />
          <Preferences {...preferences} />
        </header>
        <form className="signin" onSubmit={handleSubmit} autoComplete="off">
          <h1>
            {tr(changing ? "Change your password" : setup ? "Create administrator" : "Sign in to Mist")}
          </h1>
          <p>
            {tr(
              changing
                ? "Use the one-time code from the Mist installer. Choose a new password to open the console."
                : setup
                  ? "Set up the first administrator account."
                  : "Manage computers and disk images.",
            )}
          </p>
          {changing ? (
            <>
              <label htmlFor="code">{tr("Installation code")}</label>
              <input
                id="code"
                autoComplete="one-time-code"
                autoFocus
                required
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </>
          ) : (
            <>
              <label htmlFor="username">{tr("Username")}</label>
              <input
                id="username"
                name="username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </>
          )}
          <label htmlFor="password">{tr(changing ? "New password" : "Password")}</label>
          <div className="secret">
            <input
              id="password"
              autoComplete={changing || setup ? "new-password" : "current-password"}
              type={visible ? "text" : "password"}
              required
              minLength={changing || setup ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="tool"
              title={tr(visible ? "Hide password" : "Show password")}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {changing && (
            <>
              <label htmlFor="confirm">{tr("Repeat new password")}</label>
              <input
                id="confirm"
                type="password"
                autoComplete="new-password"
                required
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
            </>
          )}
          {(setup || changing) && <small>{tr("8–72 bytes")}</small>}
          {error && <div role="alert">{tr(error)}</div>}
          <button type="submit" className="primary" disabled={loading}>
            {tr(
              loading ? "Please wait…" : changing ? "Save and sign in" : setup ? "Create account" : "Sign in",
            )}{" "}
            <ArrowRight size={18} />
          </button>
          {changing && (
            <button
              type="button"
              className="mt-4 text-sm underline"
              disabled={loading}
              onClick={() => {
                setTemporary("");
                setPassword("");
                setCode("");
                setRepeat("");
                setVisible(false);
                setError("");
                setUsername("");
              }}
            >
              {tr("Back to sign in")}
            </button>
          )}
        </form>
        <footer>Mist {auth.version}</footer>
      </section>
    </main>
  );
}
