export type RouteCoordinate = readonly [longitude: number, latitude: number];

export interface StoryRoute {
  readonly id: string;
  readonly name: string;
  readonly status: "route" | "estimated" | "schematic" | "missed" | "observed";
  readonly waypointTimes?: readonly (readonly number[])[];
  readonly paths: readonly (readonly RouteCoordinate[])[];
  readonly untrackedConnector?: boolean;
}

interface RoutePlace {
  readonly id: string;
  readonly name: string;
  readonly geometry?: { readonly type: string; readonly coordinates: unknown } | null;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

function line(value: unknown): value is readonly RouteCoordinate[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.every(
      (position) =>
        Array.isArray(position) &&
        position.length >= 2 &&
        Number.isFinite(position[0]) &&
        Number.isFinite(position[1]),
    )
  );
}

const zonedWaypoint =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;

function recordedWaypointTimes(
  paths: readonly (readonly RouteCoordinate[])[],
  input: unknown,
): readonly (readonly number[])[] | undefined {
  if (!Array.isArray(input) || input.length !== paths.length) return undefined;
  let previous = Number.NEGATIVE_INFINITY;
  const times: number[][] = [];
  for (const [index, path] of paths.entries()) {
    const row: unknown = input[index];
    if (!Array.isArray(row) || row.length !== path.length) return undefined;
    const points: number[] = [];
    for (const [pointIndex, value] of row.entries()) {
      if (typeof value !== "string") return undefined;
      const match = zonedWaypoint.exec(value);
      if (!match) return undefined;
      const [, year, month, day, hour] = match;
      const date = new Date(`${year}-${month}-${day}T00:00Z`);
      const timestamp = Date.parse(value);
      const coordinate = path[pointIndex];
      if (!coordinate) return undefined;
      const [longitude, latitude] = coordinate;
      if (
        date.getUTCDate() !== Number(day) ||
        Number(hour) > 23 ||
        Math.abs(longitude) > 180 ||
        Math.abs(latitude) > 90 ||
        !Number.isFinite(timestamp) ||
        timestamp <= previous
      )
        return undefined;
      points.push(timestamp);
      previous = timestamp;
    }
    times.push(points);
  }
  return times;
}

export function storyRoutes(
  places: readonly RoutePlace[],
  selectedIds: readonly string[],
): StoryRoute[] {
  const members = new Set(selectedIds);
  return places.flatMap(({ id, name, geometry, attributes }) => {
    if (!(members.has(id) && geometry)) return [];
    const coordinates =
      geometry.type === "LineString"
        ? [geometry.coordinates]
        : geometry.type === "MultiLineString" && Array.isArray(geometry.coordinates)
          ? geometry.coordinates
          : [];
    const paths = coordinates
      .filter(line)
      .map((positions) => positions.map(([longitude, latitude]) => [longitude, latitude] as const));
    if (!paths.length) return [];

    const route = attributes?.["route"] as
      | {
          readonly status?: unknown;
          readonly coverage?: unknown;
          readonly waypointTimes?: unknown;
        }
      | undefined;
    const status = route?.status;
    const waypointTimes =
      status === "observed" && paths.length === coordinates.length
        ? recordedWaypointTimes(paths, route?.waypointTimes)
        : undefined;
    return [
      {
        id,
        name,
        paths,
        ...(status === "estimated" && route?.coverage === "untracked-connector"
          ? { untrackedConnector: true }
          : {}),
        ...(waypointTimes ? { waypointTimes } : {}),
        status:
          status === "estimated" ||
          status === "schematic" ||
          status === "missed" ||
          status === "observed"
            ? status
            : "route",
      },
    ];
  });
}
