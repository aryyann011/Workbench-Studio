export const LIMITS = {
  promptChars: 4000,
  enrichLabelChars: 80,
  feedbackMessageChars: 2000,
  feedbackEmailChars: 254,
  feedbackPerWindow: 5,
  codeChars: 200_000,
  graphNodes: 500,
  graphEdges: 1000,
  graphJsonChars: 1_000_000,
} as const;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validatePrompt(input: unknown): ValidationResult<string> {
  if (typeof input !== "string") {
    return { ok: false, error: "Prompt must be text." };
  }

  const value = input.trim();
  if (!value) {
    return { ok: false, error: "No text provided" };
  }

  if (value.length > LIMITS.promptChars) {
    return { ok: false, error: `Prompt is too long (max ${LIMITS.promptChars} characters).` };
  }

  return { ok: true, value };
}

export function validateEnrichLabel(input: unknown): ValidationResult<string> {
  if (typeof input !== "string") {
    return { ok: false, error: "Label must be text." };
  }

  const value = input.trim();
  if (!value) {
    return { ok: false, error: "Label is required." };
  }

  if (value.length > LIMITS.enrichLabelChars) {
    return { ok: false, error: `Label is too long (max ${LIMITS.enrichLabelChars} characters).` };
  }

  return { ok: true, value };
}

export type FeedbackInput = {
  message: string;
  email: string | null;
  rating: number | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateFeedback(input: unknown): ValidationResult<FeedbackInput> {
  if (!isPlainObject(input)) {
    return { ok: false, error: "Invalid request body." };
  }

  const rawMessage = input.message;
  if (typeof rawMessage !== "string" || !rawMessage.trim()) {
    return { ok: false, error: "Message is required." };
  }

  const message = rawMessage.trim();
  if (message.length > LIMITS.feedbackMessageChars) {
    return { ok: false, error: `Message is too long (max ${LIMITS.feedbackMessageChars} characters).` };
  }

  let email: string | null = null;
  if (input.email !== undefined && input.email !== null && input.email !== "") {
    if (typeof input.email !== "string") {
      return { ok: false, error: "Email must be text." };
    }

    const trimmedEmail = input.email.trim();
    if (trimmedEmail) {
      if (trimmedEmail.length > LIMITS.feedbackEmailChars || !EMAIL_PATTERN.test(trimmedEmail)) {
        return { ok: false, error: "Please enter a valid email address." };
      }
      email = trimmedEmail;
    }
  }

  let rating: number | null = null;
  const rawRating = input.rating;
  if (rawRating !== undefined && rawRating !== null && rawRating !== "" && rawRating !== 0) {
    const parsed = typeof rawRating === "number" ? rawRating : Number(rawRating);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
      return { ok: false, error: "Rating must be a whole number from 1 to 5." };
    }
    rating = parsed;
  }

  return { ok: true, value: { message, email, rating } };
}

export type WorkspacePayload = {
  code: string;
  nodes: unknown[];
  edges: unknown[];
};

export function validateWorkspacePayload(input: {
  code?: unknown;
  nodes?: unknown;
  edges?: unknown;
}): ValidationResult<WorkspacePayload> {
  if (typeof input.code !== "string" || !input.code.trim()) {
    return { ok: false, error: "Code must be non-empty text." };
  }

  if (input.code.length > LIMITS.codeChars) {
    return { ok: false, error: `Code is too large (max ${LIMITS.codeChars} characters).` };
  }

  if (!Array.isArray(input.nodes) || !Array.isArray(input.edges)) {
    return { ok: false, error: "Canvas nodes and edges must be arrays." };
  }

  if (input.nodes.length > LIMITS.graphNodes) {
    return { ok: false, error: `Too many nodes (max ${LIMITS.graphNodes}).` };
  }

  if (input.edges.length > LIMITS.graphEdges) {
    return { ok: false, error: `Too many edges (max ${LIMITS.graphEdges}).` };
  }

  if (!input.nodes.every(isPlainObject) || !input.edges.every(isPlainObject)) {
    return { ok: false, error: "Canvas nodes and edges must be objects." };
  }

  let size = 0;
  try {
    size = JSON.stringify({ nodes: input.nodes, edges: input.edges }).length;
  } catch {
    return { ok: false, error: "Canvas data is not serializable." };
  }

  if (size > LIMITS.graphJsonChars) {
    return { ok: false, error: "Canvas data is too large." };
  }

  return { ok: true, value: { code: input.code, nodes: input.nodes, edges: input.edges } };
}
