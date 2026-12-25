const ascii = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');

/** Prewarm both HUD bitmap weights. DynamicBitmapFont adds glyphs for other player-entered text on demand. */
const latinHudGlyphs = ascii + 'áéíóúüñÁÉÍÓÚÜÑ¿¡·×…․‘’“”«»–—−•→✓★⭐∞²€£¥₽  ';

const armenianGlyphs = 'ԱԲԳԴԵԶԷԸԹԺԻԼԽԾԿՀՁՂՃՄՅՆՇՈՉՊՋՌՍՎՏՐՑՒՓՔՕՖՙ՚՛՜՝՞՟ՠաբգդեզէըթժիլխծկհձղճմյնշոչպջռսվտրցւփքօֆևֈ։֊֍֎֏ﬓﬔﬕﬖﬗ';
export const hudGlyphs = latinHudGlyphs + armenianGlyphs;
