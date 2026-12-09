/*
 * A survey of the crest and its two fall lines. Each row describes a saddle,
 * spur or outcrop, with heights measured from the previous junction. Release
 * landmarks occupy the junctions in order. The survey continues past them.
 */
const strata = [
  { rise: 108, crest: .30, bend: [.16, .57], west: [-.05, -25], east: [.53, -88], stone: 0 },
  { rise: 136, crest: .66, bend: [.37, .62, .28, .78], west: [.08, -32], east: [1.02, -150], stone: 2 },
  { rise: 94, crest: .54, bend: [.73, .39], west: [.27, -74], east: [.89, -17], stone: 1 },
  { rise: 151, crest: .67, bend: [.43, .71, .50, .87], west: [-.04, 20], east: [.93, -83], stone: 0 },
  { rise: 82, crest: .42, bend: [.53, -.16, .43, .18], west: [.22, -71], east: [1.08, -36], stone: 3 },
  { rise: 113, crest: .36, bend: [.24, .51, .31, .74], west: [.14, -68], east: [.75, -41], stone: 1 },
  { rise: 133, crest: .63, bend: [.38, .66, .45, .90], west: [.18, -47], east: [1.06, -118], stone: 2 },
  { rise: 89, crest: .74, bend: [.78, .44, .76, .74], west: [.27, 32], east: [.96, 9], stone: 0 },
  { rise: 145, crest: .52, bend: [.69, .24], west: [.07, -64], east: [.91, -119], stone: 3 },
  { rise: 112, crest: .30, bend: [.39, .78], west: [.10, -13], east: [1.09, -10], stone: 1 },
  { rise: 89, crest: .46, bend: [.25, .32, .29, .64], west: [-.04, -52], east: [.73, -66], stone: 0 },
  { rise: 134, crest: .61, bend: [.58, .33], west: [.21, -18], east: [.96, -20], stone: 2 },
  { rise: 104, crest: .33, bend: [.45, .59], west: [-.08, 6], east: [1.05, -77], stone: 3 },
  { rise: 126, crest: .48, bend: [.29, .61, .36, .76], west: [.02, -54], east: [.81, -19], stone: 1 },
];

const base = { elevation: 0, crest: .12, west: [-.09, -80], east: [.75, -115] };
const point = (x, y) => ({ x, y });
const pair = ({ x, y }) => x + " " + y;
const line = (from, to) => "M" + pair(from) + " L" + pair(to);
const facet = (edge, ...points) => edge + points.map(vertex => " L" + pair(vertex)).join("") + " Z";

export function surveyMountain(releases, width) {
  const stations = [base];
  for (let index = 0; index < releases.length + 1; index++) {
    const layer = strata[index % strata.length];
    const range = Math.floor(index / strata.length);
    // Keep the existing survey fixed when more of the range comes into view.
    const rise = layer.rise + 12 * Math.sin(range * 2.7 + index * range);
    stations.push({ ...layer, rise, elevation: stations.at(-1).elevation + rise });
  }

  const floor = Math.max(0, 238 - stations.at(-2).elevation);
  const ground = stations.at(-1).elevation + 32;
  const height = ground + 76 + floor;
  const project = (x, elevation) => point(Math.round(x * width * 10) / 10, Math.round((ground - elevation) * 10) / 10);
  const crest = station => project(station.crest, station.elevation);
  const bank = (station, side) => project(station[side][0], station.elevation + station[side][1]);

  const ridges = stations.slice(1).map((station, index) => {
    const lower = stations[index];
    const start = crest(lower);
    const end = crest(station);
    const [bendX, bendRise, turnX, turnRise] = station.bend;
    const bend = project(bendX, lower.elevation + station.rise * bendRise);
    const turn = turnX === undefined ? null : project(turnX, lower.elevation + station.rise * turnRise);
    const edge = line(start, bend) + (turn ? " Q" + pair(turn) + " " : " L") + pair(end);

    const walls = ["west", "east"].map(side => {
      const foot = bank(lower, side);
      const shoulder = bank(station, side);
      return [facet(edge, foot), facet(line(end, shoulder), foot)];
    });
    return { end, edge, walls, stone: station.stone };
  });

  const landmarks = releases.map((item, index) => ({
    ...ridges[index].end,
    item,
    labelSide: stations[index + 1].crest > .49 ? "left" : "right",
  }));
  const foot = facet(line(crest(base), bank(base, "west")), point(0, height), point(width, height), bank(base, "east"));

  // Broad, distant spurs sit behind the surveyed ridge. Their crests fade
  // into the valley and run out of the frame at both sides.
  const ranges = stations
    .filter((_, index) => index % 4 === 0)
    .map(({ elevation }, index) => {
      const east = index % 2 === 0;
      const view = (x, delta) => project(east ? 1 - x : x, elevation + delta);
      const outer = view(-.08, 205);
      const summit = view(east ? .12 : .19, east ? 336 : 361);
      const notch = view(east ? .22 : .24, east ? 262 : 240);
      const spur = view(east ? .29 : .31, east ? 281 : 279);
      const edge = line(outer, summit) + " L" + pair(notch) +
        " L" + pair(spur) + " L" + pair(view(.44, 29));
      return {
        mass: facet(edge, view(.46, -79), view(-.08, -115)),
        light: facet(line(outer, summit), view(.095, 254), view(.21, 127), view(-.08, -67)),
        scree: facet(line(notch, spur), view(.275, 196), view(.18, 148)),
      };
    });

  return { height, landmarks, ridges, foot, ranges };
}
