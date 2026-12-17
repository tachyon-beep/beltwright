export interface OnboardingStep {
  title: string;
  body: string;
}

/** Four-step coach shown over the stage; step 4 in UiSnapshot means finished. */
export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    title: 'Resources & caps',
    body: 'Kestrel Station runs on ore, ice, parts, food, fuel, and scrip. Depots raise storage caps, hab-pods house the six crew, and every crew member eats one food each day. Keep an eye on the resource chips along the top.',
  },
  {
    title: 'Build a module',
    body: 'In Station works, select a module card, choose a free pad cell, then Place module. Modules cost parts; hydro-farms, fuel-stills, ore-smelters, and rec-decks change what the station produces each day.',
  },
  {
    title: 'Dispatch a mission',
    body: 'Open Sector dispatch to send Sparrow or Bulwark. Pick a mission, a docked ship, and crew with the required roles one by one — never automatically. The preview updates live before you commit the dispatch.',
  },
  {
    title: 'Objectives & victory',
    body: 'Four objectives latch as you meet them: stockpile resources, build a smelter and fuel-still, finish missions at three sites, and recover the Drydock Wreck at high morale. Complete all four to secure the station. The simulation stays paused until you press Resume. Save and Load use one browser slot; loading resumes paused.',
  },
];
