import { readFile } from 'node:fs/promises';

const root = '/Users/haykkirakosyan/StudioProjects/get-them-out/output/design-concepts/train-story';
const titles = [
  'The Rescue\nTrain', 'The evacuation\nstopped here', 'Get them out',
  'A moving home', 'The route\nis broken', 'The first\ndeparture',
  'The next\ndestination', 'A route\nto safety',
];
const bodies = [
  'Rescue people.\nBuild their moving home.\nKeep the journey going.',
  'A zombie outbreak has\ncut off the city.\nAn abandoned train is\nthe crowd’s chance to get out.',
  'Solve rescue puzzles.\nEarn gems.\nBring the people you save\naboard the train.',
  'Use gems to build carriages.\nArrange useful rooms, then\nwatch the crowd put them\nto work.',
  'A collapsed bridge blocks\nthe way. Build a crane carriage\nand place the missing section.',
  'The bridge holds.\nThe train moves.\nThen a new rescue signal\ncomes from farther ahead.',
  'A flooded station.\nA dark tunnel.\nEach new place gives the train\nsomething useful to build.',
  'Reach the safe terminal.\nLeave working stations behind\nfor everyone still waiting.',
];

function textbox(slide, name, text, position, style) {
  return slide.shapes.add({
    geometry: 'textbox', name, position, fill: 'none',
    line: { style: 'solid', fill: 'none', width: 0 },
    text: { text, style: {
      typeface: 'Arial Rounded MT Bold', color: '#352C25',
      alignment: 'left', verticalAlignment: 'top',
      autoFit: 'none', wrap: 'none', insets: 0, ...style,
    } },
  });
}

export async function author({ presentation, input }) {
  const source = JSON.parse(await readFile(`${root}/story-and-prompts.json`, 'utf8'));
  const results = [];
  for (const index of input.indices) {
    const spec = source.slides[index];
    const slide = index === 0 ? presentation.slides.getItem(0) : presentation.slides.add({ width: 1280, height: 720 });
    slide.size = { width: 1280, height: 720 };
    slide.background.fill = '#F4E7D9';
    slide.images.add({
      path: `${root}/images/${spec.slug}.png`,
      alt: spec.scene,
      fit: 'cover', position: { left: 0, top: 0, width: 1280, height: 720 },
    });
    const titleTop = index === 0 ? 186 : 192;
    const titleSize = index === 0 ? 74 : 56;
    const titleLines = titles[index].split('\n').length;
    const bodyTop = titleTop + titleLines * (titleSize * 1.16) + 22;
    textbox(slide, 'story-title', titles[index],
      { left: 64, top: titleTop, width: 490, height: titleLines * titleSize * 1.2 + 10 },
      { fontSize: titleSize, bold: true });
    textbox(slide, 'story-caption', bodies[index],
      { left: 66, top: bodyTop, width: 450, height: 198 },
      { typeface: 'Arial', fontSize: 27, color: '#756456' });
    if (index === 0) {
      textbox(slide, 'concept-label', 'GET THEM OUT · STORY CONCEPT',
        { left: 67, top: 132, width: 470, height: 32 },
        { typeface: 'Arial', fontSize: 19, bold: true, color: '#9F570F' });
    }
    slide.speakerNotes.text = [
      `Scene ${index + 1}: ${spec.title.replaceAll('\n', ' ')}.`,
      'Proposed Build-mode story for Get Them Out, for discussion before implementation.',
      'All survivors remain identical, faceless, anonymous characters. No named protagonists, costumes or character identities.',
      spec.body.replaceAll('\n', ' '),
      index >= 6 ? 'These later locations and destination are possible future chapters, not committed scope.' : '',
      'Illustration generated with built-in ImageGen. Text remains editable. Exact prompts and source assets are saved in output/design-concepts/train-story/story-and-prompts.json.',
    ].filter(Boolean).join('\n\n');
    results.push({ index, title: titles[index], slideId: slide.toSnapshot().aid });
  }
  return { slides: results, total: presentation.slides.items.length };
}
