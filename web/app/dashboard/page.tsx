import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getUserByGithubId, getRecentSubmissions } from "@/lib/db";
import { DashboardClient } from "@/components/DashboardClient";

export const metadata: Metadata = {
  title: "Dashboard",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function Dashboard() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) redirect("/");

  const user = await getUserByGithubId(session.githubId);
  if (!user) {
    redirect("/");
    return null;
  }

  const submissions = await getRecentSubmissions(user.id);

  return (
    <DashboardClient
      user={{
        username: user.github_username,
        extensionToken: user.extension_token,
        repo:
          user.target_repo_owner && user.target_repo_name
            ? `${user.target_repo_owner}/${user.target_repo_name}`
            : null,
        aiProvider: user.ai_provider || "gemini",
        hasAiKey: Boolean(user.ai_api_key),
        aiModel: user.ai_model || "",
        aiBaseUrl: user.ai_base_url || "",
      }}
      submissions={submissions}
    />
  );
}
