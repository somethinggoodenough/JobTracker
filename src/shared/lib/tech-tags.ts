const aliases: Record<string, string> = {
  go: "Go", golang: "Go", k8s: "Kubernetes", kubernetes: "Kubernetes",
  js: "JavaScript", javascript: "JavaScript", ts: "TypeScript", typescript: "TypeScript",
  postgres: "PostgreSQL", postgresql: "PostgreSQL",
  py: "Python", python: "Python", python3: "Python",
  "c plus plus": "C++", cpp: "C++", "c++": "C++",
  node: "Node.js", nodejs: "Node.js", "node.js": "Node.js",
  react: "React", reactjs: "React", "react.js": "React",
  aws: "AWS", "amazon web services": "AWS", gcp: "GCP", "google cloud": "GCP",
  pytorch: "PyTorch", torch: "PyTorch", tf: "TensorFlow", tensorflow: "TensorFlow",
  sql: "SQL", redis: "Redis", docker: "Docker", cuda: "CUDA", rust: "Rust",
  java: "Java", kafka: "Kafka", mysql: "MySQL", mongodb: "MongoDB", linux: "Linux",
};

export function normalizeTechnology(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  return Object.hasOwn(aliases, key) ? aliases[key] : key;
}

export function normalizeTechnologies(values: unknown[]) {
  return [...new Set(values.map(normalizeTechnology).filter(Boolean))];
}

/** A technology tag: `key` is what filters match on, `label` is what people see. */
export type TechTag = { key: string; label: string };

/** Known aliases get their canonical name; anything else keeps its own spelling. */
export function techTag(value: unknown): TechTag | null {
  if (typeof value !== "string") return null;
  const label = value.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!label) return null;
  const normalized = normalizeTechnology(label);
  const canonical = normalized !== label.toLowerCase();
  return { key: normalized.toLowerCase(), label: canonical ? normalized : label };
}

/** Unique tags, first spelling wins. */
export function techTags(values: unknown[]): TechTag[] {
  const tags = new Map<string, TechTag>();
  for (const value of values) {
    const tag = techTag(value);
    if (tag && !tags.has(tag.key)) tags.set(tag.key, tag);
  }
  return [...tags.values()];
}

/** `?tags=python,k8s` → normalized keys (at most 10). */
export function parseTagFilter(value: string | null | undefined): string[] {
  if (!value) return [];
  return [...new Set(value.split(",").map(part => techTag(part)?.key).filter((key): key is string => !!key))].slice(0, 10);
}
