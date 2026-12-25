const root = '/Users/haykkirakosyan/StudioProjects/get-them-out/output/design-concepts/train-story';
export const revision = [
  {
    title: 'One train.\nOne story.',
    body: 'Play a puzzle. Earn gems.\nReturn to the train and make\nthe next story event happen.',
    titleId: 'sh/zqt8fa90', bodyId: 'sh/8vmpszax',
    notes: 'The deck shows the separate Rescue mode followed by moments inside one persistent animated Build scene. Rescue and Build are separate gameplay scenes; gems connect progression. The train and all its completed repairs persist within Build. All characters remain identical and anonymous.',
  },
  {
    title: 'Rescue is\nits own mode',
    body: 'Play puzzles on the Rescue screen.\nMore rescued means more gems.\nThen switch to the Build screen.',
    titleId: 'sh/7upsbql0', bodyId: 'sh/critgf25',
    imageId: 'im/h03ep8fi', image: '03-rescue-separate-mode.png',
    notes: 'Approved opening: start in an extremely easy door-rotation puzzle on the separate Rescue screen, earn gems, then switch screens into Build. There is no physical route from a puzzle exit into the train, no puzzle device in Build, and no transfer of rescued characters into the Build crowd. More rescued people still earn more gems. The first story task must be affordable from the introductory reward. A dedicated introductory board versus adapting an existing board remains an implementation decision; no puzzle layout is changed by this design revision.',
  },
  {
    title: 'Bring the train\nto life',
    body: 'Spend the first gems on power.\nTap the switch: lights glow,\nthe engine wakes,\nand the radio crackles.',
    titleId: 'sh/ydszmt83', bodyId: 'sh/zelgfy9o',
    imageId: 'im/98vehsra', image: '02-abandoned-station.png',
    notes: 'Proposed first story event: restore power. After payment, one forgiving touch on the highlighted switch starts a short animation. This is an interaction with the story, not another skill test. The same damaged train becomes visibly alive. The specific event and interaction are proposals for approval before implementation.',
  },
  {
    title: 'Show what\ncomes next',
    body: 'The radio reveals the next need.\nShow its gem cost on the train.\nPlay more puzzles to fund it.\nNo rescued-person requirement.',
    titleId: 'sh/2pgrmpgf', bodyId: 'sh/xwraloz2',
    notes: 'Approved loop: show the next task before sending the player back to puzzles. Proposed opening consequence: a distress signal comes from beyond the damaged route. Repair a carriage, then acquire the capability needed to reach the signal. One active task is attached to the relevant object; a compact action area shows gem price or shortfall and a Rescue action. No character count, passenger capacity, population resource or worker requirement gates tasks. Crowd animation is atmospheric. Freeform furniture placement from the earlier concept is not required for this story-led direction.',
  },
  {
    title: 'A bigger\nreason to play',
    body: 'The bridge is out.\nA crane carriage can fix it.\nSave gems across several puzzles,\nthen watch the repair happen.',
    titleId: 'sh/d0zm9kra', bodyId: 'sh/qdo3e5sj',
    notes: 'Approved: a story task may require earnings from more than one puzzle. Proposed larger payoff: reveal the missing bridge section and the crane carriage before the player starts saving. On payment, a simple hook/placement gesture triggers the bridge repair. Avoid arbitrary unrelated purchases; the event solves a visible problem. Exact prices are deliberately unset. The current ten-level prototype has finite reward claims and pays replay improvements only, so the authored prototype story must fit the available gem budget. Repeatable gem farming is not approved.',
  },
  {
    title: 'Travel inside\nthe same scene',
    body: 'The wheels turn.\nThe station slides away.\nKeep the train in view as\nnew surroundings arrive.',
    titleId: 'sh/xcrq5sju', bodyId: 'sh/wbypwn29',
    notes: 'Proposed continuous travel: keep the familiar three-quarter camera and Build HUD. Wheels turn and the ground, track and station scroll past the train. Bring the repaired bridge into view, cross it, and settle at the next stop within the same scene. No chapter picker, separate cutscene screen or replacement train. Small repairs do not force departure; milestone events move the journey. Limited camera pans/zooms focus attention, then restore the familiar framing.',
  },
  {
    title: 'A new problem.\nThe same train.',
    body: 'A tunnel needs light.\nA station needs a pump.\nEach repair reveals the next event.\nThe crowd reacts around you.',
    titleId: 'sh/xoba1sni', bodyId: 'sh/zihw7a50',
    notes: 'Possible future story situations, not committed content: a dark tunnel needs lighting, a flooded station needs a pump. These locations arrive around the existing train. Every purchased capability remains visibly attached where appropriate. Identical figures wait, board, wave and use rooms, without names or workforce statistics. Train length can be handled by gentle reframing or panning inside the same scene.',
  },
  {
    title: 'Every repair\nmoves the story',
    body: 'Spend gems. Touch the world.\nWatch an event unfold.\nReach safety, then discover\nwho still needs a way out.',
    titleId: 'sh/u5gvq14r', bodyId: 'sh/f6pwzm5c',
    notes: 'Emotional goal: lead an anonymous crowd to safety and reopen a rescue route. Motivation comes from wanting to see the next visible event and the accumulated changes to the train. Proposed interaction pattern: spend gems, perform one easy contextual touch, watch a consequence and reveal the next situation. Avoid long dialogue, named heroes, separate story screens and a detached shopping checklist. This deck is a design proposal; no game source has been changed.',
  },
];

export async function integrate({ presentation, input }) {
  for (const index of input.indices) {
    const spec = revision[index];
    const slide = presentation.slides.getItem(index);
    const title = presentation.resolve(spec.titleId);
    const caption = presentation.resolve(spec.bodyId);
    title.text = spec.title;
    const fontSize = index === 0 ? 74 : 56;
    const top = index === 0 ? 186 : 192;
    title.position = { left: 64, top, width: 490, height: fontSize * 2.4 + 10 };
    caption.text = spec.body;
    caption.position = { left: 66, top: top + fontSize * 2.32 + 22, width: 450, height: 198 };
    if (spec.image) presentation.resolve(spec.imageId).replace({ path: `${root}/images/${spec.image}` });
    slide.speakerNotes.text = `DESIGN REVISION — ONE CONTINUOUS BUILD STORY\n\n${spec.notes}\n\nAll task identities, interactions and later locations are proposals. User-approved constraints: puzzle-first onboarding; gems fund story tasks; next task visible; larger tasks can span several puzzles; one persistent animated Build scene; all survivors identical; more rescued people still earn more gems.\n\nMODE SEPARATION: Rescue and Build have separate gameplay scenes. Gems connect their progression. Navigate between screens; never place puzzle gates or exits inside the train scene. Build figures are ambient story characters, not transferred puzzle survivors or construction resources.\n\nThe illustration is a concept frame, not an implemented game screen. Captions are editable.`;
  }
  return { updated: input.indices.map(index => index + 1), total: presentation.slides.items.length };
}
