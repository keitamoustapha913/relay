// Only errors in the generated review can be repaired by asking for it again.
export class ReviewValidationError extends Error {
  readonly problem: string;
  constructor(problem: string) {
    super(problem + " Use /goal resume to retry.");
    this.problem = problem;
  }
}
