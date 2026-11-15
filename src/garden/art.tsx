import Svg, { Circle, Ellipse, G, Path } from "react-native-svg";

import type { TreeStage } from "@/garden/model";
import type { Palette } from "@/garden/palette";

type TreeProps = {
  p: Palette;
  height: number;
  stage: TreeStage;
  fruiting: boolean;
  wilting: boolean;
};

/** A tree is a juz. It is a sapling, then a young tree, then full; it fruits when solid. */
export function Tree({ p, height, stage, fruiting, wilting }: TreeProps) {
  const width = (height * 100) / 120;
  if (stage === "sapling") {
    return (
      <Svg width={width} height={height} viewBox="0 0 100 120">
        <Ellipse
          cx={50}
          cy={116}
          rx={16}
          ry={3.5}
          fill={p.trunk}
          opacity={0.5}
        />
        <Path
          d="M50 116V78"
          stroke={p.trunk}
          strokeWidth={4}
          strokeLinecap="round"
          fill="none"
        />
        <Path
          d="M50 96c-16-2-21-14-19-21 14 0 19 11 19 21zM50 86c16-2 21-14 19-21-14 0-19 11-19 21z"
          fill={p.leafLight}
        />
      </Svg>
    );
  }
  const young = stage === "young";
  return (
    <Svg width={width} height={height} viewBox="0 0 100 120">
      <G scale={young ? 0.78 : 1} origin="50, 120">
        <Path
          d="M44 120C47 98 47 84 43 70L57 70C54 86 54 100 58 120z"
          fill={p.trunk}
        />
        <Path
          d="M50 80L33 60M50 76L69 58"
          stroke={p.trunk}
          strokeWidth={4}
          strokeLinecap="round"
          fill="none"
        />
        <G fill={young ? p.leafLight : p.leaf}>
          <Circle cx={30} cy={52} r={22} />
          <Circle cx={70} cy={50} r={23} />
          <Circle cx={50} cy={30} r={26} />
          <Circle cx={50} cy={58} r={22} />
          <Circle cx={20} cy={40} r={14} />
          <Circle cx={82} cy={36} r={14} />
        </G>
        <G fill={young ? p.leaf : p.leafDark}>
          <Circle cx={63} cy={63} r={15} />
          <Circle cx={80} cy={54} r={11} />
          <Circle cx={38} cy={68} r={9} />
        </G>
        {!young && (
          <G fill={p.leafLight}>
            <Circle cx={40} cy={23} r={14} />
            <Circle cx={25} cy={44} r={10} />
            <Circle cx={61} cy={35} r={10} />
            <Circle cx={74} cy={28} r={6} />
          </G>
        )}
        {wilting && (
          <G fill={p.wilt}>
            <Circle cx={74} cy={50} r={13} />
            <Circle cx={66} cy={64} r={8} opacity={0.85} />
          </G>
        )}
        {fruiting && (
          <G fill={p.flowers[1]}>
            <Circle cx={34} cy={48} r={4.5} />
            <Circle cx={58} cy={26} r={4.5} />
            <Circle cx={70} cy={56} r={4.5} />
            <Circle cx={46} cy={64} r={4.5} />
            <Circle cx={24} cy={38} r={4.5} />
            <Circle cx={78} cy={34} r={4.5} />
          </G>
        )}
      </G>
    </Svg>
  );
}

type FlowerProps = {
  p: Palette;
  size: number;
  kind: number;
  color: string;
  wilting: boolean;
};

/** A flower is a surah. Three kinds: daisy, tulip and lavender. */
export function Flower({ p, size, kind, color, wilting }: FlowerProps) {
  const fill = wilting ? p.wilt : color;
  return (
    <Svg width={size} height={size * 1.5} viewBox="0 0 20 30">
      <G rotation={wilting ? 34 : 0} origin="10, 30">
        <Path
          d="M10 30V13"
          stroke={p.leaf}
          strokeWidth={2}
          strokeLinecap="round"
          fill="none"
        />
        <Path d="M10 25c-4 0-6-3-6-5 4 0 6 2 6 5z" fill={p.leafLight} />
        {kind === 0 && (
          <>
            <G fill={fill}>
              <Circle cx={10} cy={5} r={4} />
              <Circle cx={15} cy={9} r={4} />
              <Circle cx={13} cy={15} r={4} />
              <Circle cx={7} cy={15} r={4} />
              <Circle cx={5} cy={9} r={4} />
            </G>
            <Circle cx={10} cy={10} r={3} fill={p.sun} />
          </>
        )}
        {kind === 1 && (
          <Path d="M4 3c0 9 3 12 6 12s6-3 6-12l-3 3-3-4-3 4z" fill={fill} />
        )}
        {kind === 2 && (
          <G fill={fill}>
            <Circle cx={10} cy={3} r={2.4} />
            <Circle cx={8} cy={7} r={2.8} />
            <Circle cx={12} cy={7} r={2.8} />
            <Circle cx={10} cy={11} r={3} />
            <Circle cx={8} cy={15} r={2.6} />
            <Circle cx={12} cy={15} r={2.6} />
          </G>
        )}
      </G>
    </Svg>
  );
}

/** A bird in flight, drawn as a simple pair of wings. */
export function FlyingBird({ p, size }: { p: Palette; size: number }) {
  return (
    <Svg width={size} height={size * 0.42} viewBox="0 0 24 10">
      <Path
        d="M1 8Q6 0 12 7Q18 0 23 8"
        stroke={p.bird}
        strokeWidth={2}
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}

/** A perched bird; birds are awards. */
export function PerchedBird({
  p,
  size,
  color,
}: {
  p: Palette;
  size: number;
  color: string;
}) {
  return (
    <Svg width={size} height={size * 0.72} viewBox="0 0 24 17">
      <Ellipse cx={9} cy={10} rx={8} ry={5.5} fill={color} />
      <Circle cx={16} cy={6} r={4.5} fill={color} />
      <Path d="M20 6l4 1.200-4 1.200z" fill={p.flowers[1]} />
      <Circle cx={17} cy={5} r={1} fill={p.bird} />
      <Path d="M3 9l-3-3 1 5z" fill={color} />
    </Svg>
  );
}

export function Cloud({ p, width }: { p: Palette; width: number }) {
  return (
    <Svg width={width} height={width * 0.52} viewBox="0 0 60 31">
      <G fill={p.cloud}>
        <Circle cx={13} cy={18} r={13} />
        <Circle cx={31} cy={14} r={14} />
        <Circle cx={47} cy={19} r={12} />
        <Path d="M13 18h34v13H13z" />
      </G>
    </Svg>
  );
}
