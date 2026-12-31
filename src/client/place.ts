// Where Nexy runs: an Own1 with its studios, a computer with chat only, or Nexy Cloud (chat only,
// hosted). The server says which.
const root = typeof document === "undefined" ? undefined : document.documentElement;
const place = root?.dataset.place ?? "own1";
export const onOwn1 = place === "own1";
export const inCloud = place === "cloud";
export const here = onOwn1 ? "this Own1" : inCloud ? "Nexy Cloud" : "this computer";
const apps = new Set((root?.dataset.apps ?? "").split(" ").filter(Boolean));
// a beta build shows the BETA badge and can send reports to the Nexy team
export const isBeta = root?.dataset.beta === "1";
// a shared Own 1 reached with a guest code: it takes text only
export const onGuestCode = root?.dataset.guest === "1";
// whose Own 1 that is, as the app names it ("John's Own 1")
export const guestOn = (onGuestCode && root?.dataset.guestOn) || "the shared Own 1";
// whose Own 1 this computer's AI runs on (a guest code, or a device paired for AI only), or ""
export const sharedOn = (place === "computer" && root?.dataset.guestOn) || (onGuestCode ? guestOn : "");
// images made on that Own 1 through the app's router (api/v1/image), not on this computer
export const sharedImages = (!!sharedOn || inCloud) && root?.dataset.images === "shared";
// where such an image is made, as a sentence names it
export const imagesOn = sharedOn || "a shared computer";
export const TEXT_ONLY = "This shared Own 1 takes text only; describe the image in words.";
// memory across chats and routines: this person may keep them here, or may once they have an account
export const keepsHere = root?.dataset.keeps === "yes";
export const keepsOnceSignedIn = root?.dataset.keeps === "signin";
// where they are kept, as a sentence says it
export const kept = inCloud ? "in your Nexy Cloud account" : "on this machine";
// the other whole-box features and the engine pick, as the server allows them here
export const boxHere = root?.dataset.box === "1";
export const enginesHere = root?.dataset.engines === "1";
// projects and their team of agents: Own Startup on an Own1; on Nexy Cloud Nexy's own (api/v1/projects), for people
// on a plan. The same calls and shapes, so the project views are the same.
export const projectsApi = inCloud ? "/api/v1/projects" : "/api/apps/startup/api/pm/projects";
export const projectsApp = inCloud ? "Nexy" : "Own Startup";
export const teamsNeedPlan = inCloud && root?.dataset.teams === "plan";
// where work runs, at the end of a sentence or a label: on Nexy Cloud there is no machine of the person's to name
export const onMachine = inCloud ? "" : " on this machine";
export const onDevice = inCloud ? "" : " · on device";
export const hasStudio = (id: string): boolean => apps.has(id);
// building pages: the Own Build studio, or on a computer the engine's builder
export const buildsHere = !onOwn1 && apps.has("builder");
export const hasApp = (id: string): boolean => apps.has(id) || (id === "build" && buildsHere);
// diagrams: the Own Build studio, or on Nexy Cloud the builder (as a drawing on one page)
export const diagramsHere = apps.has("build") || (inCloud && buildsHere);
// speech on this computer (the desktop app) or Own Voice on an Own1: same calls, different home
export const localVoice = root?.dataset.voice === "local";
export const voiceApi = (op: "stt" | "tts" | "voices"): string => (localVoice ? `/api/v1/voice/${op}` : `/api/apps/voice/api/${op}`);
// Nexy Cloud is "Coming soon" (setup and Home): never offered as a place to do something today.
// In Nexy Cloud no word of GPUs or an Own1: a paying member read it as where their work ran
export const notHereYet = (what: string): string => inCloud
  ? `${what} isn't available in Nexy Cloud yet.`
  : `${what} isn't in Nexy on this computer yet; it's coming in an update. It works today on an Own1.`;
// Images on a computer are switched on in Nexy Home, where its hardware can run them. The page
// can't tell whether it can, so the wording covers both.
export const imagesOff = (): string => onOwn1 || inCloud ? notHereYet("Making images")
  // never "on this Mac" to someone whose AI is on another Own 1
  : sharedOn ? `Making images isn't available from ${sharedOn} right now. Try again later, or ask its owner.`
  : `Making images is off. Turn on "Make images on this ${/Windows/.test(navigator.userAgent) ? "PC" : "Mac"}" in Nexy Home first. If Home doesn't offer it, this computer can't make images, but an Own1 can.`;
// the address shown on built pages
export const siteHost = onOwn1 ? "own1.local" : "this-computer.local";
