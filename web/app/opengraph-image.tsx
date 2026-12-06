import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "LeetGeek — Auto-Commit Coding Solutions to GitHub";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#f5ead8",
          color: "#201e1d",
          fontFamily: "sans-serif",
        }}
      >
        {/* Top brand row */}
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "60px",
              height: "60px",
              borderRadius: "16px",
              background: "#ffe1d0",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <svg width="34" height="34" viewBox="0 0 24 24" fill="#c67139">
              <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
            </svg>
          </div>
          <span style={{ fontSize: "40px", fontWeight: 800, letterSpacing: "-0.02em" }}>
            LeetGeek
          </span>
        </div>

        {/* Hero copy */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div
            style={{
              fontSize: "64px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              color: "#201e1d",
            }}
          >
            Your solutions,
            <br />
            committed for you.
          </div>
          <div
            style={{
              fontSize: "26px",
              color: "#645c50",
              lineHeight: 1.4,
              maxWidth: "900px",
            }}
          >
            Auto-commit LeetCode, GeeksforGeeks, CodeChef, Codeforces & HackerRank
            to GitHub — with AI revision notes and smart hints.
          </div>
        </div>

        {/* Bottom pills */}
        <div style={{ display: "flex", gap: "14px", flexWrap: "wrap" }}>
          {[
            "LeetCode",
            "GeeksforGeeks",
            "CodeChef",
            "Codeforces",
            "HackerRank",
            "AI Revision Notes",
          ].map((label) => (
            <div
              key={label}
              style={{
                padding: "10px 20px",
                borderRadius: "999px",
                background: "#ebddc5",
                border: "1px solid rgba(32, 30, 29, 0.14)",
                fontSize: "20px",
                fontWeight: 600,
                color: "#201e1d",
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
