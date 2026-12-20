import { useState } from "react";
import { Lock, UserCheck } from "lucide-react";
import { Brand } from "./Brand";
import { api } from "../api/client";
import type { AuthState } from "../types";

interface Props {
  auth: AuthState;
  onAuthenticated: () => void;
}

export function AuthGate({ auth, onAuthenticated }: Props) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (auth.setup_required) {
        await api.authSetup(username, password);
      } else {
        await api.authLogin(username, password);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="console login">
      <div className="panel signin">
        <div className="mast"><Brand/></div>
        <h2>{auth.setup_required ? "Create administrator account" : "Management Console Login"}</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1.5">Username</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Password</label>
            <input
              type="password"
              required
              minLength={auth.setup_required ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={auth.setup_required ? "8–72 bytes" : "Enter password"}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium py-2.5 text-sm transition cursor-pointer"
          >
            {auth.setup_required ? <UserCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            {loading ? "Please wait..." : auth.setup_required ? "Create Admin & Start" : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
