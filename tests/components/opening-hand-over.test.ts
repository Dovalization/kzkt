import { describe, expect, it } from "vitest";

import { createBoardShare } from "@/components/landing/opening-hand-over";

import type { BoardLight } from "@/board/light";

const FILM_LIGHT: BoardLight = {
  nodes: new Map([["client", 0.4]]),
  edges: new Map(),
  lift: new Map([["client", -3]]),
};
const SCROLL_LIGHT: BoardLight = {
  nodes: new Map([["client", 1]]),
  edges: new Map(),
  lift: new Map(),
};

const createBoard = () => {
  const told: { light: BoardLight | undefined; trafficFactor: number | undefined }[] = [];
  const last = {
    light: undefined as BoardLight | undefined,
    trafficFactor: undefined as number | undefined,
  };
  return {
    told,
    board: {
      setLight: (light: BoardLight | undefined) => {
        last.light = light;
        told.push({ ...last });
      },
      setTraffic: (trafficFactor: number) => {
        last.trafficFactor = trafficFactor;
        told.push({ ...last });
      },
    },
  };
};

describe("the board's light and traffic while the opening plays", () => {
  it("takes the film's and none of the scroll's", () => {
    const { board, told } = createBoard();
    const share = createBoardShare();
    share.setBoard(board);
    share.startFilm();

    share.film.setTraffic(0);
    share.scroll.setTraffic(1);
    share.scroll.setLight(undefined);
    share.film.setLight(FILM_LIGHT);

    expect(told).toEqual([
      { light: undefined, trafficFactor: 0 },
      { light: FILM_LIGHT, trafficFactor: 0 },
    ]);
    expect(share.isFilmTelling()).toBe(true);
  });

  it("goes back to the scroll with the film's last light and traffic, and the film's later calls are dropped", () => {
    const { board, told } = createBoard();
    const share = createBoardShare();
    share.setBoard(board);
    share.startFilm();
    share.film.setTraffic(0.75);
    share.film.setLight(FILM_LIGHT);

    const handed = share.takeFromFilm();
    share.film.setTraffic(3);
    share.scroll.setLight(SCROLL_LIGHT);
    share.scroll.setTraffic(1);
    share.film.setLight(FILM_LIGHT);

    expect(handed).toEqual({ light: FILM_LIGHT, trafficFactor: 0.75 });
    expect(share.isFilmTelling()).toBe(false);
    expect(told.at(-1)).toEqual({ light: SCROLL_LIGHT, trafficFactor: 1 });
    expect(told.map((each) => each.trafficFactor)).not.toContain(3);
    expect(told).toHaveLength(4);
  });

  it("keeps what the film told before the board drew, and gives nothing to a board that is not there", () => {
    const share = createBoardShare();
    share.startFilm();
    share.film.setTraffic(0);

    expect(share.takeFromFilm()).toEqual({ light: undefined, trafficFactor: 0 });
  });

  it("is the scroll's from the start when no opening plays", () => {
    const { board, told } = createBoard();
    const share = createBoardShare();
    share.setBoard(board);

    share.film.setTraffic(0);
    share.scroll.setTraffic(1);

    expect(told).toEqual([{ light: undefined, trafficFactor: 1 }]);
  });
});
