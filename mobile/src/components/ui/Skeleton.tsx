import React, { useEffect, useRef } from "react";
import { Animated, DimensionValue, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useReduceMotion } from "../../hooks/useReduceMotion";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";
import { Button } from "./Button";

interface SkeletonBoxProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: any;
}

export function SkeletonBox({
  width = "100%",
  height = 14,
  borderRadius = 6,
  style,
}: SkeletonBoxProps) {
  const { colors } = useTheme();
  const reduceMotion = useReduceMotion();
  const opacity = useRef(new Animated.Value(0.65)).current;

  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(0.65);
      return;
    }
    opacity.setValue(0.45);
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.9,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 750,
          useNativeDriver: true,
        }),
      ])
    );
    anim.start();
    return () => anim.stop();
  }, [opacity, reduceMotion]);

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.separator,
          opacity,
        },
        style,
      ]}
    />
  );
}

export function SkeletonListCard({ rows = 3 }: { rows?: number }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.flatCard, { backgroundColor: colors.surface }]}>
      {Array.from({ length: rows }).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.listRow,
            idx > 0 && {
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: colors.separator,
            },
          ]}
        >
          <View style={styles.listTextCol}>
            <SkeletonBox width="55%" height={15} />
            <SkeletonBox width="75%" height={12} />
          </View>
          <SkeletonBox width={52} height={22} borderRadius={radius.full} />
        </View>
      ))}
    </View>
  );
}

export function SectionError({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { colors } = useTheme();

  return (
    <View
      style={[
        styles.errorCard,
        { backgroundColor: colors.surface },
      ]}
    >
      <View style={styles.errorRow}>
        <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
        <Text style={[type.caption, { color: colors.danger, flex: 1 }]}>{message}</Text>
        {onRetry ? <Button title="Retry" variant="secondary" size="sm" onPress={onRetry} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flatCard: {
    borderRadius: radius.card,
    overflow: "hidden",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 6,
    gap: spacing.sm,
  },
  listTextCol: {
    flex: 1,
    gap: 8,
  },
  errorCard: {
    borderRadius: radius.card,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
});
