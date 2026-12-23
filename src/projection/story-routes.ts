export type RouteCoordinate = readonly [longitude: number, latitude: number];

export interface StoryRoute {
  readonly id: string;
  readonly name: string;
  readonly status: "route" | "estimated" | "schematic" | "missed" | "observed";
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
      | { readonly status?: unknown; readonly coverage?: unknown }
      | undefined;
    const status = route?.status;
    return [
      {
        id,
        name,
        paths,
        ...(status === "estimated" && route?.coverage === "untracked-connector"
          ? { untrackedConnector: true }
          : {}),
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
