import React, { useEffect, useRef } from "react";
import { Animated, DimensionValue, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";
import { Button } from "./Button";
import { Card } from "./Card";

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
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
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
  }, [opacity]);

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
  return (
    <Card divided>
      {Array.from({ length: rows }).map((_, idx) => (
        <View key={idx} style={styles.listRow}>
          <View style={styles.listTextCol}>
            <SkeletonBox width="55%" height={15} />
            <SkeletonBox width="75%" height={12} />
          </View>
          <SkeletonBox width={52} height={22} borderRadius={radius.full} />
        </View>
      ))}
    </Card>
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
    <Card style={styles.errorCard}>
      <View style={styles.errorRow}>
        <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
        <Text style={[type.caption, { color: colors.danger, flex: 1 }]}>{message}</Text>
        {onRetry ? <Button title="Retry" variant="secondary" size="sm" onPress={onRetry} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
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
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
});
