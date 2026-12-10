export const devOrigin = "https://nlllqsfdhfiwticrcrnp.supabase.co";
export const adoptionPath = "/dev-traineruebernahme/";

export function allowedPreview(origin: string, path: string, host: string, revision: string) {
  return /^[a-f0-9]{40}$/.test(revision) && /^paddlio-[a-z0-9]+-paddlio\.vercel\.app$/.test(host)
    && origin === "https://" + host && path === adoptionPath + revision;
}

export const devOnlyFetch: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== devOrigin) throw new Error("DEV-Ziel stimmt nicht");
  return fetch(input, { ...init, redirect: "error" });
};

export async function operatorMatches(id: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") === "3059adc2cd643ded61ae4ab6f251aa66072cc3315657c13c4066e1e5d492c6da";
}
