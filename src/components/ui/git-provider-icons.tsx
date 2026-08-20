import type { GitProvider } from "@/shared/infra/git-provider-identity";
import type { ComponentProps, JSX } from "react";

/**
 * The two Git provider marks, because lucide does not carry them.
 *
 * Brand icons were removed from `lucide-react` — every other icon in this app
 * comes from there, and these two cannot. So they are inline SVG rather than a
 * dependency for two paths.
 *
 * **Monochrome, filled with `currentColor`.** GitLab's mark is orange and
 * GitHub's is black, and neither survives contact with this palette: a
 * hardcoded brand colour would be the only colour in `src/` outside
 * `globals.css`, and it would read wrong on both themes. Taking the tone from
 * the text beside it is what every other icon here does, and it is also what
 * both vendors' own monochrome guidance allows.
 *
 * `fill` rather than `stroke`, which is why they take no `strokeWidth` and why
 * they are sized rather than scaled: a stroked outline of a logo is a redrawing
 * of it, and these are the real geometry.
 */

type GitProviderIconProps = ComponentProps<"svg">;

export function GitHubIcon(props: GitProviderIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23a11.5 11.5 0 0 1 3-.405c1.02.005 2.045.138 3.003.405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

export function GitLabIcon(props: GitProviderIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="m23.6004 9.5927-.0337-.0862L20.3 .9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.2907.4399l-2.2055 6.748H7.5375L5.332 1.0703a.8574.8574 0 0 0-.2907-.4399.8748.8748 0 0 0-.9997-.0539.8579.8579 0 0 0-.3362.405L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.462-1.8633 5.0062-3.7489.0125-.0107a6.0657 6.0657 0 0 0 2.0021-7.0023z" />
    </svg>
  );
}

/**
 * The mark for one, so a caller holding a `GitProvider` does not branch on it.
 *
 * The lookup is `Record<GitProvider, …>` rather than a conditional, which is what
 * makes a third provider fail to compile until it has a mark — the same trick
 * `TEXT_TONE` and its three siblings use in `shared/lib/colours.ts`.
 */
const MARKS: Record<GitProvider, (props: GitProviderIconProps) => JSX.Element> = {
  github: GitHubIcon,
  gitlab: GitLabIcon,
};

export function GitProviderIcon({
  gitProvider,
  ...props
}: GitProviderIconProps & { gitProvider: GitProvider }) {
  const Mark = MARKS[gitProvider];
  return <Mark {...props} />;
}
