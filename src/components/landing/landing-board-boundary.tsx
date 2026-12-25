"use client";

import { Component, type ReactNode } from "react";

interface LandingBoardBoundaryProps {
  children: ReactNode;
}

interface LandingBoardBoundaryState {
  hasFailed: boolean;
}

/**
 * The page reads well with no board, so a board that fails to load or to draw leaves the page
 * as it is, with the ground and the text. React still reports the error in the console.
 */
export class LandingBoardBoundary extends Component<
  LandingBoardBoundaryProps,
  LandingBoardBoundaryState
> {
  override state: LandingBoardBoundaryState = { hasFailed: false };

  static getDerivedStateFromError(): LandingBoardBoundaryState {
    return { hasFailed: true };
  }

  override render() {
    return this.state.hasFailed ? null : this.props.children;
  }
}
