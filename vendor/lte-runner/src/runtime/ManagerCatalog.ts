import type { LteBalance, LteCharacter } from "./types";

export type ManagerCategory = "manager" | "specialist" | "global" | "collector";

export interface ManagerCatalogEntry {
  character: LteCharacter;
  category: ManagerCategory;
  displayName: string;
  role: string;
  catalogNumber: number;
}

export interface ManagerCatalogGroup {
  category: ManagerCategory;
  title: string;
  entries: ManagerCatalogEntry[];
}

interface StationCharacter {
  character: LteCharacter;
  stationVisualSlot: number;
}

export function buildManagerCatalog(balance: LteBalance): ManagerCatalogGroup[] {
  const stationManagers: StationCharacter[] = [];
  const stationSpecialists: StationCharacter[] = [];
  const globalManagers: LteCharacter[] = [];
  const collectors: LteCharacter[] = [];
  const businessById = new Map(balance.businesses.map((business) => [business.id, business]));

  for (const character of balance.characters) {
    if (character.kind === "repeater") {
      collectors.push(character);
      continue;
    }
    if (character.upgradeBusinessId !== null) {
      const business = businessById.get(character.upgradeBusinessId);
      if (!business) {
        throw new Error(
          `Station manager '${character.id}' targets unknown station '${character.upgradeBusinessId}'.`,
        );
      }
      const entry = { character, stationVisualSlot: business.visualSlot };
      if (business.active.requiredCharacterId === character.id) stationManagers.push(entry);
      else stationSpecialists.push(entry);
      continue;
    }
    if (character.businessInfluence === 2) {
      globalManagers.push(character);
      continue;
    }
    throw new Error(`Manager '${character.id}' has no supported manager category.`);
  }

  stationManagers.sort((left, right) => (
    left.stationVisualSlot - right.stationVisualSlot || compareCharacters(left.character, right.character)
  ));
  stationSpecialists.sort((left, right) => (
    left.stationVisualSlot - right.stationVisualSlot || compareCharacters(left.character, right.character)
  ));
  globalManagers.sort(compareCharacters);
  collectors.sort(compareCharacters);

  return [
    {
      category: "manager",
      title: "Managers",
      entries: stationManagers.map(({ character, stationVisualSlot }) => ({
        character,
        category: "manager",
        displayName: `Bonfire Manager ${stationVisualSlot + 1}`,
        role: `Automates Bonfire ${stationVisualSlot + 1}`,
        catalogNumber: stationVisualSlot + 1,
      })),
    },
    {
      category: "specialist",
      title: "Specialists",
      entries: stationSpecialists.map(({ character, stationVisualSlot }) => ({
        character,
        category: "specialist",
        displayName: `Bonfire Specialist ${stationVisualSlot + 1}`,
        role: `Boosts Bonfire ${stationVisualSlot + 1}`,
        catalogNumber: stationVisualSlot + 1,
      })),
    },
    {
      category: "global",
      title: "Global",
      entries: globalManagers.map((character, index) => ({
        character,
        category: "global",
        displayName: `Global Manager ${index + 1}`,
        role: "Boosts every station",
        catalogNumber: index + 1,
      })),
    },
    {
      category: "collector",
      title: "Collectors",
      entries: collectors.map((character, index) => ({
        character,
        category: "collector",
        displayName: character.currencyCollector ? "Currency Manager" : `Collector ${index + 1}`,
        role: character.currencyCollector ? "Produces Training Points; collect when ready" : "Automates collection",
        catalogNumber: index + 1,
      })),
    },
  ];
}

export function managerDisplayName(balance: LteBalance, character: LteCharacter): string {
  for (const group of buildManagerCatalog(balance)) {
    const entry = group.entries.find((candidate) => candidate.character.id === character.id);
    if (entry) return entry.displayName;
  }
  throw new Error(`Manager catalog does not contain '${character.id}'.`);
}

function compareCharacters(left: LteCharacter, right: LteCharacter): number {
  return left.visualSlot - right.visualSlot || left.id.localeCompare(right.id);
}
