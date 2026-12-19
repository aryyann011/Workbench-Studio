import { currentUser } from "@clerk/nextjs/server";
import { User, KeyRound } from "lucide-react";
import Image from "next/image";

export default async function SettingsPage() {
  const user = await currentUser();
  const isAiConfigured = Boolean(process.env.GOOGLE_API_KEY);

  return (
    <div className="p-8 w-full max-w-4xl mx-auto text-foreground">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2 text-foreground">Settings</h1>
        <p className="text-muted-foreground">View your account and the server-side AI configuration.</p>
      </div>

      <div className="space-y-8">
        {user && (
          <div className="border border-border bg-card rounded-xl p-6">
            <div className="flex items-center gap-3 mb-6 pb-4 border-b border-border">
              <User className="w-5 h-5 text-blue-500" />
              <h2 className="text-lg font-semibold">User Account</h2>
            </div>
            
            <div className="flex items-center gap-6">
              <Image
                src={user.imageUrl}
                alt={user.fullName || "User Profile"}
                width={64}
                height={64}
                className="w-16 h-16 rounded-full border-2 border-border"
              />
              <div className="space-y-1">
                <h3 className="font-semibold text-lg">{user.fullName || "Developer"}</h3>
                <p className="text-sm text-muted-foreground">{user.primaryEmailAddress?.emailAddress}</p>
              </div>
            </div>
          </div>
        )}

        <div className="border border-border bg-card rounded-xl p-6">
          <div className="flex items-center gap-3 mb-6 pb-4 border-b border-border">
            <KeyRound className="w-5 h-5 text-amber-500" />
            <h2 className="text-lg font-semibold">Gemini AI Model</h2>
          </div>
          
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-muted rounded-lg border border-border">
              <div className="space-y-1">
                <h4 className="font-semibold text-sm">Default Model Config</h4>
                <p className="text-xs text-muted-foreground font-mono">Gemini 2.5 Flash (Server-managed key)</p>
              </div>
              <span
                className={`text-xs font-semibold px-3 py-1 rounded-full border ${
                  isAiConfigured
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-amber-400 bg-amber-500/10 border-amber-500/20"
                }`}
              >
                {isAiConfigured ? "Connected" : "Not configured"}
              </span>
            </div>

            <p className="text-xs text-muted-foreground">
              The Gemini API key is configured on the server via the <span className="font-mono">GOOGLE_API_KEY</span> environment variable. Per-user custom keys are not supported.
            </p>
          </div>
        </div>

      </div>
    </div>
  );
}
