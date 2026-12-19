import clearHighwayImg from '@/src/assets/images/route_clear_highway_1797691622356.jpg';
import overcastCorridorImg from '@/src/assets/images/route_overcast_corridor_1797691623789.jpg';
import rainHighwayImg from '@/src/assets/images/route_rain_highway_1797691624891.jpg';
import windyPlainsImg from '@/src/assets/images/route_windy_plains_1797691622450.jpg';
import type { ReadingScene } from '@/src/components/ui/reading-morph-card';
import type { RouteRiskSummaryData } from '@/src/types/risk';
import type { RouteWeatherSummary } from '@/src/types/weather';

const CLEAR_SCENE: ReadingScene = {
  src: clearHighwayImg,
  alt: 'Wide freight highway curving through open plains under clear morning light',
};

const OVERCAST_SCENE: ReadingScene = {
  src: overcastCorridorImg,
  alt: 'Interstate corridor winding through misty hills under overcast skies',
};

const RAIN_SCENE: ReadingScene = {
  src: rainHighwayImg,
  alt: 'Rain-slicked multi-lane highway reflecting headlights beneath dark storm clouds',
};

const WINDY_SCENE: ReadingScene = {
  src: windyPlainsImg,
  alt: 'Long-haul highway across windswept plains beneath sweeping dusk clouds',
};

export const DEFAULT_ROUTE_SCENES: ReadingScene[] = [
  CLEAR_SCENE,
  OVERCAST_SCENE,
  WINDY_SCENE,
  RAIN_SCENE,
];

/**
 * Picks the cover scene to best match a suggested route's weather/risk profile,
 * while keeping the remaining corridor views available in the morph carousel.
 */
export function getRouteScenes(
  index: number,
  weatherSummary: RouteWeatherSummary | null,
  riskSummary: RouteRiskSummaryData | null,
  isRecommended: boolean,
): ReadingScene[] {
  const highestRisk = riskSummary?.highest_risk ?? null;
  const maxPrecipMm = weatherSummary?.max_precip_mm ?? 0;
  const maxSnowCm = weatherSummary?.max_snow_cm ?? 0;
  const maxWindMph = weatherSummary?.max_wind_mph ?? 0;

  let primary: ReadingScene;

  if (maxPrecipMm >= 2.0 || maxSnowCm > 0 || highestRisk === 'severe' || highestRisk === 'no_travel') {
    primary = RAIN_SCENE;
  } else if (maxWindMph >= 25 || highestRisk === 'high') {
    primary = WINDY_SCENE;
  } else if (highestRisk === 'moderate' || maxPrecipMm > 0.2) {
    primary = OVERCAST_SCENE;
  } else if (isRecommended) {
    primary = CLEAR_SCENE;
  } else {
    const cycle = [CLEAR_SCENE, OVERCAST_SCENE, WINDY_SCENE, RAIN_SCENE];
    primary = cycle[index % cycle.length];
  }

  return [
    primary,
    ...DEFAULT_ROUTE_SCENES.filter((scene) => scene.src !== primary.src),
  ];
}

/**
 * Picks a freight-corridor image that matches a single checkpoint's weather and risk state.
 */
export function getCheckpointScene(
  conditionText: string | null | undefined,
  windMph: number | null | undefined,
  precipMm: number | null | undefined,
  snowCm: number | null | undefined,
  finalRisk: string | null | undefined,
): string {
  const text = (conditionText ?? '').toLowerCase();
  if (
    (precipMm ?? 0) >= 1 ||
    (snowCm ?? 0) > 0 ||
    finalRisk === 'severe' ||
    finalRisk === 'no_travel' ||
    /rain|storm|thunder|shower|drizzle|snow|sleet|blizzard/.test(text)
  ) {
    return rainHighwayImg;
  }
  if ((windMph ?? 0) >= 22 || finalRisk === 'high' || /wind|gale|gust/.test(text)) {
    return windyPlainsImg;
  }
  if (
    finalRisk === 'moderate' ||
    /cloud|overcast|fog|mist|haze/.test(text)
  ) {
    return overcastCorridorImg;
  }
  return clearHighwayImg;
}
