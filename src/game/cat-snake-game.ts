import { Object3D, Vector3 } from "three";
import type { Scene } from "three";

export interface CatSnakeGameOptions {
  scene: Scene;
  stepSize?: number;
  initialLength?: number;
  catFactory?: (index: number) => Object3D;
}

export class CatSnakeGame {
  private readonly scene: Scene;
  private readonly stepSize: number;
  private readonly catFactory: (index: number) => Object3D;
  private readonly segments: Object3D[] = [];
  private direction = new Vector3(1, 0, 0);
  private growthPending = 0;

  public constructor(options: CatSnakeGameOptions) {
    this.scene = options.scene;
    this.stepSize = options.stepSize ?? 1;
    this.catFactory = options.catFactory ?? (() => new Object3D());

    const initialLength = options.initialLength ?? 3;
    for (let index = 0; index < initialLength; index += 1) {
      const segment = this.catFactory(index);
      const xPosition = index === 0 ? 0 : -index * this.stepSize;
      segment.position.set(xPosition, 0, 0);
      this.segments.push(segment);
      this.scene.add(segment);
    }
  }

  public getSegments(): readonly Object3D[] {
    return this.segments;
  }

  public getSegmentPositions(): readonly Vector3[] {
    return this.segments.map((segment) => segment.position.clone());
  }

  public setDirection(direction: Vector3): void {
    if (direction.lengthSq() === 0) {
      return;
    }

    this.direction = direction.clone().normalize();
  }

  public queueGrowth(amount = 1): void {
    this.growthPending += Math.max(1, amount);
  }

  public advance(): void {
    if (this.segments.length === 0) {
      return;
    }

    const previousPositions = this.segments.map((segment) => segment.position.clone());
    const nextHead = previousPositions[0].clone().add(this.direction.clone().multiplyScalar(this.stepSize));

    this.segments[0]?.position.copy(nextHead);

    for (let index = 1; index < this.segments.length; index += 1) {
      this.segments[index]?.position.copy(previousPositions[index - 1] as Vector3);
    }

    if (this.growthPending <= 0) {
      return;
    }

    const tailPosition = previousPositions[previousPositions.length - 1] ?? new Vector3();
    const newSegment = this.catFactory(this.segments.length);
    newSegment.position.copy(tailPosition);
    this.segments.push(newSegment);
    this.scene.add(newSegment);
    this.growthPending -= 1;
  }
}
