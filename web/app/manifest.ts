import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LeetGeek",
    short_name: "LeetGeek",
    description:
      "Auto-commit LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank solutions to GitHub with AI revision notes.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5ead8",
    theme_color: "#c67139",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
