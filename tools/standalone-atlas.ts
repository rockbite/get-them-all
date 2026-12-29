import { ExtensionType, extensions, Spritesheet, Texture, type SpritesheetData } from 'pixi.js';

// Export-only loader: atlas aliases/cache behavior stay the same, with no file requests.
extensions.add({
  extension: { type: ExtensionType.LoadParser, name: 'standalone-atlas' },
  id: 'standalone-atlas',
  async load(_url: string, options: { data: { atlas: SpritesheetData; image: string } }) {
    const image = new Image();
    image.src = options.data.image;
    await image.decode();
    const sheet = new Spritesheet({ texture: Texture.from(image), data: options.data.atlas });
    await sheet.parse();
    return sheet;
  },
  unload(sheet: Spritesheet) { sheet.destroy(true); },
});
