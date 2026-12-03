import React, { useEffect, useMemo, useState } from "react";
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

export interface ChartBarPoint {
  bucket: string;
  primary: number;
  secondary?: number;
}

interface MiniChartProps {
  data: ChartBarPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  height?: number;
}

export function MiniChart({
  data,
  primaryLabel,
  secondaryLabel,
  height = 160,
}: MiniChartProps) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const bucketSignature = useMemo(() => data.map((d) => d.bucket).join("|"), [data]);
  useEffect(() => {
    setSelectedIdx(null);
  }, [bucketSignature]);

  const onLayout = (e: LayoutChangeEvent) => {
    setWidth(e.nativeEvent.layout.width);
  };

  const maxVal = useMemo(
    () => Math.max(1, ...data.map((d) => Math.max(d.primary, d.secondary ?? 0))),
    [data]
  );

  const activePoint =
    selectedIdx !== null && data[selectedIdx]
      ? data[selectedIdx]
      : data[data.length - 1];

  const padY = 8;
  const plotHeight = height - padY * 2;
  const count = data.length;
  const gap = count > 16 ? 3 : 6;
  const barWidth =
    width > 0 && count > 0
      ? Math.max(2, Math.min(28, (width - gap * (count - 1)) / count))
      : 10;
  const totalBarsWidth = count * barWidth + Math.max(0, count - 1) * gap;
  const startX = Math.max(0, (width - totalBarsWidth) / 2);
  const halfGap = gap / 2;
  const edgePad = Math.min(startX, Math.max(halfGap, 8));

  return (
    <View>
      {activePoint ? (
        <View style={styles.tooltipRow}>
          <Text style={[type.caption, { color: colors.textSecondary }]}>
            {activePoint.bucket}
          </Text>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={[styles.dot, { backgroundColor: colors.accent }]} />
              <Text style={[type.caption, { color: colors.text, fontWeight: "600" }]}>
                {primaryLabel}: {activePoint.primary.toLocaleString()}
              </Text>
            </View>
            {secondaryLabel && activePoint.secondary !== undefined ? (
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: colors.danger }]} />
                <Text style={[type.caption, { color: colors.text, fontWeight: "600" }]}>
                  {secondaryLabel}: {activePoint.secondary.toLocaleString()}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={[styles.chartBox, { height }]} onLayout={onLayout}>
        {width > 0 && count > 0 ? (
          <>
            <Svg width={width} height={height}>
              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = padY + plotHeight * (1 - ratio);
                return (
                  <Line
                    key={ratio}
                    x1={0}
                    y1={y}
                    x2={width}
                    y2={y}
                    stroke={colors.separator}
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />
                );
              })}

              {data.map((pt, idx) => {
                const x = startX + idx * (barWidth + gap);
                const h = Math.max(2, (pt.primary / maxVal) * plotHeight);
                const y = padY + plotHeight - h;
                const isSelected = selectedIdx === idx;
                const barOpacity = selectedIdx === null || isSelected ? 1 : 0.45;

                return (
                  <React.Fragment key={`${pt.bucket}-${idx}`}>
                    <Rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={h}
                      rx={Math.min(4, barWidth / 2)}
                      fill={colors.accent}
                      opacity={barOpacity}
                    />
                    {pt.secondary && pt.secondary > 0 ? (
                      <Rect
                        x={x}
                        y={padY + plotHeight - Math.max(2, (pt.secondary / maxVal) * plotHeight)}
                        width={barWidth}
                        height={Math.max(2, (pt.secondary / maxVal) * plotHeight)}
                        rx={Math.min(4, barWidth / 2)}
                        fill={colors.danger}
                        opacity={barOpacity}
                      />
                    ) : null}
                  </React.Fragment>
                );
              })}
            </Svg>

            <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
              {data.map((pt, idx) => {
                const x = startX + idx * (barWidth + gap);
                const left = Math.max(0, x - (idx === 0 ? edgePad : halfGap));
                const right = Math.min(
                  width,
                  x + barWidth + (idx === count - 1 ? edgePad : halfGap)
                );
                const hitWidth = Math.max(1, right - left);
                const isSelected = selectedIdx === idx;

                return (
                  <Pressable
                    key={`${pt.bucket}-${idx}`}
                    style={[
                      styles.barHitTarget,
                      { left, width: hitWidth },
                    ]}
                    onPress={() => setSelectedIdx(idx === selectedIdx ? null : idx)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${pt.bucket}: ${pt.primary}`}
                  />
                );
              })}
            </View>
          </>
        ) : null}
      </View>

      {data.length > 1 ? (
        <View style={styles.axisRow}>
          <Text style={[type.caption, { color: colors.textTertiary, fontSize: 11 }]}>
            {data[0].bucket}
          </Text>
          <Text style={[type.caption, { color: colors.textTertiary, fontSize: 11 }]}>
            {data[data.length - 1].bucket}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tooltipRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm + 4,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: radius.full,
  },
  chartBox: {
    width: "100%",
    position: "relative",
  },
  barHitTarget: {
    position: "absolute",
    top: 0,
    bottom: 0,
  },
  axisRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: spacing.xs,
  },
});
