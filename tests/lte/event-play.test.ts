import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { BigNumber } from '../../src/game-data/BigNumber';
import { crateArt, crateArtKeys } from '../../src/lte/crateArt';
import { questCopy, questCopyTypes } from '../../src/lte/questCopy';
import { mergeStarRewards } from '../../src/lte/starRewards';
import type { EventContent, SkinDoc } from '../../src/lte/content/types';
import type { EventQuestView, EventReward } from '../../src/lte/economy/EventReadModel';
import { loadLteBalance } from '../../vendor/lte-runner/src/runtime';
import { goalRequirementType } from '../../vendor/lte-runner/src/runtime/GoalRuntime';
import { stationRoles } from '../../src/lte/content/bindRoles';
import { currentMonsterSkin } from '../../src/lte/content/currentMonsterSkin';

test('every pooled quest in the three schedulable balances has player copy and a guide', () => {
  assert.equal(questCopyTypes.length, 21);
  const { id, version } = currentMonsterSkin;
  const skin = JSON.parse(readFileSync(new URL(`../../backend/lte/skins/${id}/${version}/skin.json`, import.meta.url), 'utf8')) as SkinDoc;
  for (const id of ['tpb-b1', 'tpb-b2', 'tpb-b3']) {
    const balance = loadLteBalance(
      JSON.parse(
        readFileSync(new URL('../../backend/lte/balances/' + id + '/1/balance.json', import.meta.url), 'utf8')
      )
    );
    const active = stationRoles(balance).stations;
    const venue = skin.venues.find((v) => v.stations === active.length)!;
    const content = {
      skin,
      balance,
      venue: {
        layoutId: venue.layoutId,
        stations: active.map((b, i) => ({ businessId: b.id, stationId: venue.stationIds[i], slot: i })),
      },
      managers: new Map(balance.characters.map((c) => [c.id, { name: 'Conductor' }])),
    } as unknown as EventContent;
    const ids = new Set(Object.values(balance.season.goalPools).flat());
    for (const goal of balance.goals.filter((g) => ids.has(g.id))) {
      const type = goalRequirementType(goal),
        r = goal.requirements;
      const subjectId =
        type === 'own-business'
          ? r.businessToOwnId
          : type === 'automate-business'
            ? r.businessToAutomateId
            : type === 'collect-from-business'
              ? r.businessToCollectId
              : type === 'have-character-at-level'
                ? r.characterToUpgradeId
                : r.businessForLevelGoalId;
      const q = { id: goal.id, subjectId: subjectId ?? null, type, target: new BigNumber('5') } as EventQuestView;
      const copy = questCopy(q, content, []);
      assert.ok(copy.title.trim() && copy.icon && copy.guide);
      assert.doesNotMatch(copy.title, /[#@$%]|undefined|null|Open $/);
      assert.doesNotMatch(copy.guide, /null/);
      if (type === 'have-characters-at-level') {
        assert.equal(copy.title, '5 managers at Lv ' + r.characterCardLevelToReach);
      }
      if (type === 'upgrade-characters') {
        const single = questCopy({ ...q, target: new BigNumber('1') }, content, []);
        assert.equal(single.title, 'Upgrade a manager');
        assert.equal(copy.title, 'Manager upgrades');
      }
    }
  }
  assert.throws(
    () => questCopy({ id: 'repeater', type: 'collect-from-repeater' } as EventQuestView, {} as EventContent, []),
    /repeater/
  );
});

test('each supported box has an authored carton and unrecognized boxes fail', () => {
  assert.equal(crateArtKeys.length, 9);
  for (const key of crateArtKeys) assert.match(crateArt(key).icon, /^box-(small|big|event)-mini$/);
  assert.equal(crateArt('None:6').title, 'Star box');
  assert.equal(crateArt('Promo').title, 'Event pack');
  assert.throws(() => crateArt('Unknown'));
});

test('multi-star receipts merge the same reward without changing the paid quantities', () => {
  const card: EventReward = { kind: 'manager-card', id: 'm1', amount: new BigNumber('5') };
  const cash: EventReward = { kind: 'blue-cash', amount: new BigNumber('2') };
  const gems: EventReward = { kind: 'gems', amount: new BigNumber('1') };
  const stars = [[card, cash], [cash, gems], [card], [cash]].map((rewards, i) => ({
    level: i + 1,
    starIndex: i + 1,
    box: { boxKind: 'Breakpoint', boxId: 'b', rewards },
  }));
  assert.deepEqual(
    mergeStarRewards(stars).map((r) => [r.kind, r.amount.toIntegerString()]),
    [
      ['manager-card', '10'],
      ['blue-cash', '6'],
      ['gems', '1'],
    ]
  );
  assert.equal(card.amount.toIntegerString(), '5');
});
