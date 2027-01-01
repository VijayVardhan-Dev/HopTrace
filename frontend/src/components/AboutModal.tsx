import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  GitCommitHorizontal,
  Github,
  Instagram,
  Linkedin,
  Mail,
  Star,
} from "lucide-react";
import abhiramImg from "../assets/team/abhiram.jpg";
import hrudayaImg from "../assets/team/hrudaya.jpg";
import rakeshImg from "../assets/team/rakesh.jpg";
import vardhanImg from "../assets/team/vardhan.jpg";
import {
  ExpressiveLoadingIndicator,
  ExpressiveShapeBadge,
} from "./ExpressiveShapes";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

interface TeamMember {
  name: string;
  role: string;
  bio: string;
  image: string;
  lead?: boolean;
  linkedin: string;
  github: string;
  email?: string;
  instagram?: string;
}

interface RepoCommit {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: {
      name: string;
      date: string;
    };
  };
}

const REPO_URL = "https://github.com/VijayVardhan-Dev/HopTrace";
const REPO_API = "https://api.github.com/repos/VijayVardhan-Dev/HopTrace";
const COMMITS_API = `${REPO_API}/commits?per_page=8`;

const TEAM_MEMBERS: readonly TeamMember[] = [
  {
    name: "Keerthi Vardhan",
    role: "Lead & Core Developer",
    bio: "Architected the HopTrace multi-hop correlation engine, chaos simulator, FastAPI backend, external log adapter, and Material 3 Expressive interface.",
    image: vardhanImg,
    lead: true,
    linkedin: "https://www.linkedin.com/in/keerthi-vardhan-dev/",
    github: "https://github.com/VijayVardhan-Dev",
    email: "vardhankeerthi.dev@gmail.com",
    instagram: "https://www.instagram.com/anonymous__3571/",
  },
  {
    name: "Nandru Rakesh Kumar",
    role: "Strategist & Co-Developer",
    bio: "Contributed to product strategy, failure-isolation scenarios, and demo direction.",
    image: rakeshImg,
    linkedin: "https://www.linkedin.com/in/rakesh-kumar-nandru-5a3ba7389/",
    github: "https://github.com/Nandru-Rakesh-Kumar",
    instagram: "https://www.instagram.com/rakesh.pixels?knvt=c3U2eXNmemVnOHVl",
  },
  {
    name: "S J J A Abhiram",
    role: "Market Analyst & Research",
    bio: "Researched payment-gateway failure patterns, real-world webhook schemas, and industry pain points.",
    image: abhiramImg,
    linkedin: "https://www.linkedin.com/in/juhi-jeevan-aditya-abhiram-s",
    github: "https://github.com/JuhiJeevanTech",
  },
  {
    name: "Hrudaya Sagar",
    role: "Tester & QA",
    bio: "Verified edge-case flows, missing-ID scenarios, and responsive usability across devices.",
    image: hrudayaImg,
    linkedin: "https://www.linkedin.com/in/hrudaya-sagar-neeluri-004027397/",
    github: "https://github.com/Hrudayasagar33",
    instagram: "https://www.instagram.com/hrudaya_sagar._.33?evlk=djE1bW5rbzA0ejMz",
  },
];

type MdDialogEl = HTMLElement & { open: boolean };

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const diffSec = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 2592000) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function MemberSocials({ member }: { member: TeamMember }) {
  return (
    <div className="ht-social-row">
      <a
        href={member.linkedin}
        target="_blank"
        rel="noreferrer"
        className="ht-social-chip m3e-label-sm"
        aria-label={`${member.name} on LinkedIn`}
      >
        <Linkedin size={14} aria-hidden="true" />
        <span>LinkedIn</span>
      </a>
      <a
        href={member.github}
        target="_blank"
        rel="noreferrer"
        className="ht-social-chip m3e-label-sm"
        aria-label={`${member.name} on GitHub`}
      >
        <Github size={14} aria-hidden="true" />
        <span>GitHub</span>
      </a>
      {member.email && (
        <a
          href={`mailto:${member.email}`}
          className="ht-social-chip m3e-label-sm"
          aria-label={`Email ${member.name}`}
        >
          <Mail size={14} aria-hidden="true" />
          <span>Email</span>
        </a>
      )}
      {member.instagram && (
        <a
          href={member.instagram}
          target="_blank"
          rel="noreferrer"
          className="ht-social-chip m3e-label-sm"
          aria-label={`${member.name} on Instagram`}
        >
          <Instagram size={14} aria-hidden="true" />
          <span>Instagram</span>
        </a>
      )}
    </div>
  );
}

export function AboutModal({ open, onClose }: AboutModalProps) {
  const dialogRef = useRef<MdDialogEl>(null);
  const [stars, setStars] = useState<number | null>(null);
  const [commits, setCommits] = useState<RepoCommit[]>([]);
  const [loadingRepo, setLoadingRepo] = useState(false);
  const [repoError, setRepoError] = useState(false);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.open = true;
    } else if (!open && el.open) {
      el.open = false;
    }
  }, [open]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleClosed = () => onClose();
    el.addEventListener("closed", handleClosed);
    return () => el.removeEventListener("closed", handleClosed);
  }, [onClose]);

  useEffect(() => {
    if (!open || commits.length > 0) return;
    let cancelled = false;
    setLoadingRepo(true);
    setRepoError(false);

    Promise.all([
      fetch(REPO_API).then((r) => (r.ok ? r.json() : null)),
      fetch(COMMITS_API).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([repoData, commitsData]) => {
        if (cancelled) return;
        if (repoData && typeof repoData.stargazers_count === "number") {
          setStars(repoData.stargazers_count);
        }
        if (Array.isArray(commitsData)) {
          setCommits(commitsData as RepoCommit[]);
        } else {
          setRepoError(true);
        }
      })
      .catch(() => {
        if (!cancelled) setRepoError(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingRepo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, commits.length]);

  const closeDialog = () => {
    if (dialogRef.current) dialogRef.current.open = false;
    else onClose();
  };

  const lead = TEAM_MEMBERS[0];
  const teammates = TEAM_MEMBERS.slice(1);

  return (
    <md-dialog
      ref={dialogRef}
      className="ht-dialog ht-about-dialog"
      aria-label="About HopTrace developers"
    >
      <div slot="headline" className="ht-dialog-headline">
        <div>
          <span className="m3e-headline-sm">About HopTrace</span>
          <p className="ht-dialog-subtitle m3e-body-sm">
            Built with care to untangle multi-hop payment failures
          </p>
        </div>
        <md-gb-icon-button
          color="tonal"
          size="sm"
          aria-label="Close about dialog"
          onClick={closeDialog}
        >
          <md-gb-icon>close</md-gb-icon>
        </md-gb-icon-button>
      </div>

      <div slot="content" className="ht-dialog-content">
        {/* Repository & Star CTA Card */}
        <md-gb-card color="filled" className="ht-repo-card">
          <div className="ht-repo-inner">
            <div className="ht-repo-left">
              <ExpressiveShapeBadge
                shape="soft-burst"
                size={44}
                className="ht-repo-badge"
              >
                <Github size={20} aria-hidden="true" />
              </ExpressiveShapeBadge>
              <div>
                <div className="m3e-title-sm">VijayVardhan-Dev / HopTrace</div>
                <div className="m3e-body-sm ht-cell-muted">
                  Open-source payment failure isolator
                </div>
              </div>
            </div>

            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="ht-star-btn m3e-label-lg"
            >
              <Star size={16} aria-hidden="true" />
              <span>Star on GitHub</span>
              {stars !== null && (
                <span className="ht-star-count ht-tabular">{stars}</span>
              )}
            </a>
          </div>
        </md-gb-card>

        {/* Lead Developer (Featured Priority Card) */}
        <section className="ht-waterfall-section" aria-label="Team">
          <h3 className="m3e-title-md">Developers &amp; Team</h3>

          <md-gb-card color="filled" className="ht-lead-card">
            <div className="ht-lead-inner">
              <div className="ht-lead-glow" aria-hidden="true" />
              <div className="ht-lead-avatar-wrap">
                <div className="ht-m3-avatar ht-m3-avatar--lead">
                  <img
                    src={lead.image}
                    alt={lead.name}
                    className="ht-m3-avatar-img"
                  />
                </div>
                <span className="ht-lead-badge m3e-label-sm">LEAD</span>
              </div>

              <div className="ht-lead-info">
                <div className="ht-lead-head">
                  <span className="m3e-display-sm ht-lead-name">{lead.name}</span>
                  <span className="ht-pill ht-pill--surface m3e-label-sm">
                    {lead.role}
                  </span>
                </div>
                <p className="m3e-body-sm ht-lead-bio">{lead.bio}</p>
                <div className="ht-lead-tags" aria-label="Core areas">
                  <span className="ht-lead-tag m3e-label-sm">Correlation Engine</span>
                  <span className="ht-lead-tag m3e-label-sm">FastAPI</span>
                  <span className="ht-lead-tag m3e-label-sm">Log Adapter</span>
                  <span className="ht-lead-tag m3e-label-sm">Material 3 UI</span>
                </div>
                <MemberSocials member={lead} />
              </div>
            </div>
          </md-gb-card>

          {/* Supporting Team Grid (Consistent M3 Rounded Photo Frames) */}
          <div className="ht-team-grid">
            {teammates.map((member) => (
              <md-gb-card
                key={member.name}
                color="filled"
                className="ht-member-card"
              >
                <div className="ht-member-inner">
                  <div className="ht-m3-avatar ht-m3-avatar--member">
                    <img
                      src={member.image}
                      alt={member.name}
                      className="ht-m3-avatar-img"
                    />
                  </div>
                  <div className="ht-member-heading">
                    <strong className="m3e-title-sm">{member.name}</strong>
                    <span className="ht-pill ht-pill--primary m3e-label-sm ht-role-pill">
                      {member.role}
                    </span>
                  </div>
                  <p className="m3e-body-sm ht-cell-muted ht-member-bio">
                    {member.bio}
                  </p>
                  <MemberSocials member={member} />
                </div>
              </md-gb-card>
            ))}
          </div>
        </section>

        {/* Live GitHub Commits Feed */}
        <section className="ht-waterfall-section" aria-label="Recent commits">
          <div className="ht-flow-map-head">
            <h3 className="m3e-title-md">Recent commits</h3>
            <a
              href={`${REPO_URL}/commits`}
              target="_blank"
              rel="noreferrer"
              className="ht-inline-link m3e-label-md"
            >
              <span>View all</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>

          {loadingRepo ? (
            <div className="ht-dialog-loading" style={{ padding: "24px 0" }}>
              <ExpressiveLoadingIndicator
                size={38}
                label="Loading recent commits"
              />
              <span className="m3e-body-sm">Fetching repository commits…</span>
            </div>
          ) : repoError || commits.length === 0 ? (
            <md-gb-card color="filled" className="ht-bench-kpi-card">
              <div className="ht-bench-kpi-inner m3e-body-sm ht-cell-muted">
                Could not load live commits right now (offline or GitHub API
                limit). View the full history directly on{" "}
                <a
                  href={`${REPO_URL}/commits`}
                  target="_blank"
                  rel="noreferrer"
                  className="ht-inline-link"
                >
                  GitHub
                </a>
                .
              </div>
            </md-gb-card>
          ) : (
            <div className="ht-commits-list">
              {commits.map((item) => {
                const title = item.commit.message.split("\n")[0];
                return (
                  <a
                    key={item.sha}
                    href={item.html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="ht-commit-row"
                  >
                    <GitCommitHorizontal
                      size={16}
                      className="ht-commit-icon"
                      aria-hidden="true"
                    />
                    <div className="ht-commit-body">
                      <span className="m3e-body-sm ht-commit-title">
                        {title}
                      </span>
                      <span className="m3e-label-sm ht-cell-muted">
                        {item.commit.author.name} ·{" "}
                        {formatRelativeDate(item.commit.author.date)}
                      </span>
                    </div>
                    <span className="ht-pill ht-pill--neutral m3e-label-sm ht-mono">
                      {item.sha.slice(0, 7)}
                    </span>
                  </a>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <div slot="actions">
        <md-gb-button color="tonal" size="sm" onClick={closeDialog}>
          <span>Close</span>
        </md-gb-button>
      </div>
    </md-dialog>
  );
}
