import { syntheticProfile } from "./fixture.js";
import type { Profile, Filters } from "./types.js";
export const liveFixtures: Array<{
  fixture_id: string;
  profile: Profile;
  message: string;
  expected_filters: Filters;
}> = [
  {
    fixture_id: "main-normal-v1",
    profile: syntheticProfile,
    message:
      'Synthetic fixture main-normal-v1. Call match_pathways with modules ["main"] and filters {}. Do not add any other filters.',
    expected_filters: {},
  },
  {
    fixture_id: "main-filtered-v1",
    profile: syntheticProfile,
    message:
      'Synthetic fixture main-filtered-v1. Call match_pathways with modules ["main"] and filters {"destinations":["德国"],"types":["work","skilled","talent"],"excludes":["noInvest"]}. Preserve these exact filters.',
    expected_filters: {
      destinations: ["德国"],
      types: ["work", "skilled", "talent"],
      excludes: ["noInvest"],
    },
  },
  {
    fixture_id: "main-revised-v1",
    profile: {
      ...syntheticProfile,
      age: { state: "known", value: 47 },
      english: { state: "known", value: 1 },
      funds: { state: "known", value: 2000 },
    },
    message:
      'Synthetic fixture main-revised-v1. Call match_pathways with modules ["main"] and filters {}. Do not add any other filters.',
    expected_filters: {},
  },
];
