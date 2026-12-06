import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { SignInButton } from "@/components/SignInButton";
import { ThemeToggle } from "@/components/ThemeToggle";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://leet-geek.vercel.app";

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "LeetGeek",
      alternateName: ["Leet Geek", "LeetGeek Extension"],
      description:
        "Auto-commit LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank solutions to GitHub with AI revision notes and smart hints.",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#app`,
      name: "LeetGeek",
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Chrome, Microsoft Edge, Brave",
      url: SITE_URL,
      downloadUrl: `${SITE_URL}/extension.zip`,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
      featureList: [
        "Automatic GitHub commits for accepted coding submissions",
        "Supports LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank",
        "AI-generated question-wise revision notes in Revision/ folder",
        "Instant non-spoilery AI hints and YouTube walkthroughs on failed runs",
        "Works seamlessly on Google Chrome, Microsoft Edge, and Brave",
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is LeetGeek?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "LeetGeek is a free browser extension for Chrome, Edge, and Brave that automatically pushes your accepted LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank solutions to your GitHub repository, sorted and labelled.",
          },
        },
        {
          "@type": "Question",
          name: "Does LeetGeek support AI revision notes and hints?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Bring your own API key from Google Gemini, OpenAI, Groq, DeepSeek, or any OpenAI-compatible endpoint. LeetGeek generates question-wise Markdown revision notes inside your repo's Revision/ folder and provides concise AI hints when a run or submission fails.",
          },
        },
        {
          "@type": "Question",
          name: "Which browsers does LeetGeek work on?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "LeetGeek is compatible with Google Chrome, Microsoft Edge, and Brave Browser.",
          },
        },
      ],
    },
  ],
};

const FEATURES = [
  {
    title: "5 Coding Platforms",
    desc: "Auto-syncs accepted submissions from LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank.",
  },
  {
    title: "AI Revision Notes",
    desc: "Generates question-wise Markdown notes in your GitHub Revision/ folder using Gemini, OpenAI, Groq, or DeepSeek.",
  },
  {
    title: "Smart Hints & Videos",
    desc: "Stuck on a failed run? Get a concise, non-spoilery AI hint and curated YouTube solution walkthroughs.",
  },
  {
    title: "Chrome, Edge & Brave",
    desc: "Built to work reliably across Chrome, Microsoft Edge, and Brave without tracking-prevention timeouts.",
  },
];

const FAQS = [
  {
    q: "What is LeetGeek?",
    a: "LeetGeek is a free browser extension that automatically commits your accepted solutions from LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank straight to your GitHub repository.",
  },
  {
    q: "How do AI Revision Notes work?",
    a: "Add your own API key (Gemini, OpenAI, Groq, DeepSeek, or custom) in the dashboard or extension popup. Every accepted submission generates structured revision notes saved under Revision/{Platform}/{problem}.md.",
  },
  {
    q: "Can I disable AI Hints or Video Suggestions?",
    a: "Yes — both 💡 AI Hints and 📺 Video Solutions have independent toggle switches right inside the LeetGeek extension popup.",
  },
];

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session) redirect("/dashboard");

  return (
    <div style={{ minHeight: "100vh", padding: "var(--space-6)" }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          maxWidth: "1180px",
          margin: "0 auto var(--space-8)",
        }}
      >
        <span
          style={{
            display: "grid",
            placeItems: "center",
            width: "38px",
            height: "38px",
            borderRadius: "12px",
            background: "var(--color-accent-100)",
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="var(--color-accent)" stroke="none" aria-hidden="true">
            <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
          </svg>
        </span>
        <span style={{ fontFamily: "var(--font-heading)", fontSize: "22px", marginRight: "auto" }}>
          LeetGeek
        </span>
        <ThemeToggle />
      </header>

      <main style={{ maxWidth: "1040px", margin: "0 auto" }}>
        <section
          style={{
            maxWidth: "620px",
            margin: "0 auto",
            textAlign: "center",
            paddingTop: "var(--space-8)",
            paddingBottom: "var(--space-8)",
          }}
        >
          <h1 style={{ fontSize: "48px", marginBottom: "var(--space-3)" }}>
            Your solutions,
            <br />
            committed for you.
          </h1>
          <p className="text-muted" style={{ fontSize: "17px", maxWidth: "48ch", margin: "0 auto var(--space-6)" }}>
            Every accepted LeetCode, GeeksforGeeks, CodeChef, Codeforces, and HackerRank
            submission automatically pushed to your GitHub repo — sorted, labelled, and
            paired with AI revision notes.
          </p>

          <div
            style={{
              display: "flex",
              gap: "var(--space-4)",
              justifyContent: "center",
              marginBottom: "var(--space-8)",
              flexWrap: "wrap",
            }}
          >
            {["No polling", "Instant commits", "Zero maintenance"].map((f) => (
              <span
                key={f}
                className="text-muted"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px" }}
              >
                <span
                  style={{
                    display: "grid",
                    placeItems: "center",
                    width: "18px",
                    height: "18px",
                    borderRadius: "50%",
                    background: "var(--color-accent-2-500)",
                    color: "#fff",
                  }}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                {f}
              </span>
            ))}
          </div>

          <SignInButton />
        </section>

        {/* Features grid for users & search engines */}
        <section aria-labelledby="features-heading" style={{ marginTop: "var(--space-8)" }}>
          <h2 id="features-heading" style={{ fontSize: "26px", textAlign: "center", marginBottom: "var(--space-4)" }}>
            Why developers use LeetGeek
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "var(--space-3)",
            }}
          >
            {FEATURES.map((item) => (
              <article key={item.title} className="card elev-sm" style={{ padding: "var(--space-4)" }}>
                <h3 style={{ fontSize: "16px", margin: "0 0 6px" }}>{item.title}</h3>
                <p className="text-muted" style={{ fontSize: "13px", margin: 0, lineHeight: 1.5 }}>
                  {item.desc}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* FAQ section */}
        <section aria-labelledby="faq-heading" style={{ marginTop: "var(--space-8)", maxWidth: "760px", marginLeft: "auto", marginRight: "auto" }}>
          <h2 id="faq-heading" style={{ fontSize: "24px", textAlign: "center", marginBottom: "var(--space-4)" }}>
            Frequently Asked Questions
          </h2>
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-3)" }}>
            {FAQS.map((f) => (
              <article key={f.q} className="card elev-sm" style={{ padding: "var(--space-4)" }}>
                <h3 style={{ fontSize: "15px", margin: "0 0 6px" }}>{f.q}</h3>
                <p className="text-muted" style={{ fontSize: "13px", margin: 0, lineHeight: 1.55 }}>
                  {f.a}
                </p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer
        className="text-muted"
        style={{
          maxWidth: "1040px",
          margin: "var(--space-8) auto 0",
          paddingTop: "var(--space-4)",
          borderTop: "1px solid var(--color-divider)",
          display: "flex",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          fontSize: "12px",
        }}
      >
        <span>LeetGeek — Auto-commit coding solutions to GitHub</span>
        <span>Supports Chrome · Edge · Brave</span>
      </footer>
    </div>
  );
}
