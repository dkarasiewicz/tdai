import { Object3D, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { CatSnakeGame } from "../src/game/cat-snake-game.js";

type VecTuple = [number, number, number];

interface CatSnakeGameOptions {
  scene: Scene;
  stepSize?: number;
  initialLength?: number;
  catFactory?: (index: number) => Object3D;
}

const toTuple = (vector: Vector3): VecTuple => [vector.x, vector.y, vector.z];

const mapTuples = (vectors: readonly Vector3[]): VecTuple[] => vectors.map(toTuple);

describe("CatSnakeGame", () => {
  const createGame = (options: Partial<CatSnakeGameOptions> = {}) => {
    const scene = new Scene();
    const catFactory = vi.fn((index: number) => {
      const cat = new Object3D();
      cat.name = `TestCat-${index}`;
      cat.userData.kind = "cat";
      return cat;
    });

    const game = new CatSnakeGame({
      scene,
      stepSize: 2,
      initialLength: 3,
      catFactory,
      ...options,
    });

    return { game, scene, catFactory };
  };

  it("initializes a pack of cats attached to the scene with proper spacing", () => {
    const { game, scene, catFactory } = createGame();

    expect(catFactory).toHaveBeenCalledTimes(3);
    expect(game.getSegments()).toHaveLength(3);
    expect(scene.children).toEqual(expect.arrayContaining(game.getSegments() as Object3D[]));

    const positions = mapTuples(game.getSegmentPositions());
    expect(positions).toEqual([
      [0, 0, 0],
      [-2, 0, 0],
      [-4, 0, 0],
    ]);
  });

  it("moves the cat pack forward while preserving segment order", () => {
    const { game } = createGame();

    const initialPositions = mapTuples(game.getSegmentPositions());
    game.setDirection(new Vector3(0, 0, 1));
    game.advance();

    const updatedPositions = mapTuples(game.getSegmentPositions());

    expect(updatedPositions).toEqual([
      [0, 0, 2],
      initialPositions[0],
      initialPositions[1],
    ]);
  });

  it("adds a new cat to the tail after growth is queued", () => {
    const { game, scene, catFactory } = createGame();

    game.setDirection(new Vector3(1, 0, 0));
    game.advance();

    const positionsBeforeGrowth = mapTuples(game.getSegmentPositions());
    const tailBeforeGrowth = positionsBeforeGrowth[positionsBeforeGrowth.length - 1];

    game.queueGrowth();
    game.advance();

    expect(catFactory).toHaveBeenCalledTimes(4);
    expect(game.getSegments()).toHaveLength(4);
    expect(scene.children).toContain(game.getSegments()[3]);

    const positionsAfterGrowth = mapTuples(game.getSegmentPositions());
    expect(positionsAfterGrowth[positionsAfterGrowth.length - 1]).toEqual(tailBeforeGrowth);
  });
});
