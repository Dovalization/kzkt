/** A name that another design has: a fault of the name field, and not of the whole action. */
export class DesignNameTakenError extends Error {
  override name = "DesignNameTakenError";
}
