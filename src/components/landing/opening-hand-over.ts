import type { BoardLight } from "@/board/light";

interface BoardTelling {
  setLight: (light: BoardLight | undefined) => void;
  setTraffic: (trafficFactor: number) => void;
}

/** What the opening told the board last, which the scroll goes on from. */
export interface HandedBack {
  light: BoardLight | undefined;
  trafficFactor: number | undefined;
}

/**
 * The board's light and traffic have one teller at a time: the opening while it plays, then the
 * scroll. What the other one tells meanwhile does not reach the board.
 */
export const createBoardShare = () => {
  const state = { isFilmTelling: false, board: undefined as BoardTelling | undefined };
  const handed: HandedBack = { light: undefined, trafficFactor: undefined };

  return {
    film: {
      setLight: (light: BoardLight | undefined) => {
        if (!state.isFilmTelling) return;
        handed.light = light;
        state.board?.setLight(light);
      },
      setTraffic: (trafficFactor: number) => {
        if (!state.isFilmTelling) return;
        handed.trafficFactor = trafficFactor;
        state.board?.setTraffic(trafficFactor);
      },
    },
    scroll: {
      setLight: (light: BoardLight | undefined) => {
        if (!state.isFilmTelling) state.board?.setLight(light);
      },
      setTraffic: (trafficFactor: number) => {
        if (!state.isFilmTelling) state.board?.setTraffic(trafficFactor);
      },
    },
    setBoard: (board: BoardTelling) => {
      state.board = board;
    },
    isFilmTelling: () => state.isFilmTelling,
    startFilm: () => {
      state.isFilmTelling = true;
    },
    takeFromFilm: (): HandedBack => {
      state.isFilmTelling = false;
      return { ...handed };
    },
  };
};
