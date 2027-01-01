export interface Order {
  id: string;
  total?: number;
}

export type Subject = { kind: "node"; id: string } | { kind: "edge"; id: string; port: string };

export type Level = "low" | "high";

export class OrderError extends Error {
  readonly orderId: string;
  private readonly attempt = 1;

  constructor(orderId: string) {
    super(`order ${orderId}`);
    this.orderId = orderId;
  }

  describe(): string {
    return `${this.orderId}, attempt ${this.attempt}`;
  }
}

export const orderCount = 1;
