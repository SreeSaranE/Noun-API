import React, { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { fonts, radius, spacing, type } from "../../theme/tokens";

export interface MultiSelectOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface MultiSelectProps {
  label: string;
  placeholder: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  emptyText?: string;
  inline?: boolean;
}

export function MultiSelect({
  label,
  placeholder,
  options,
  selected,
  onChange,
  emptyText = "No options available",
  inline = false,
}: MultiSelectProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  const toggle = (value: string) => {
    if (selected.includes(value)) {
      onChange(selected.filter((v) => v !== value));
    } else {
      onChange([...selected, value]);
    }
  };

  const labelByValue = useMemo(
    () => new Map(options.map((o) => [o.value, o.label])),
    [options]
  );

  const renderOptionsList = (maxHeightStyle: object) =>
    options.length === 0 ? (
      <View style={styles.emptyBox}>
        <Text style={[type.caption, { color: colors.textSecondary }]}>
          {emptyText}
        </Text>
      </View>
    ) : (
      <ScrollView
        style={maxHeightStyle}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
        {options.map((opt, idx) => {
          const active = selected.includes(opt.value);
          return (
            <Pressable
              key={opt.value}
              onPress={() => toggle(opt.value)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              style={({ pressed }) => [
                styles.optionRow,
                idx > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.separator,
                },
                { opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <View style={styles.optionLeft}>
                <Text
                  style={[
                    styles.optionLabel,
                    {
                      color: colors.text,
                      fontFamily: active ? fonts.semiBold : fonts.regular,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {opt.label}
                </Text>
                {opt.subtitle ? (
                  <Text
                    style={[type.caption, { color: colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    {opt.subtitle}
                  </Text>
                ) : null}
              </View>
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: active ? colors.text : colors.separator,
                    backgroundColor: active ? colors.text : "transparent",
                  },
                ]}
              >
                {active ? (
                  <Ionicons
                    name="checkmark"
                    size={13}
                    color={colors.card}
                  />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    );

  return (
    <View style={styles.wrap}>
      <Text style={[type.caption, styles.label, { color: colors.textSecondary }]}>
        {label}
      </Text>

      <Pressable
        onPress={() => setOpen((prev) => (inline ? !prev : true))}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.trigger,
          {
            backgroundColor: colors.surface,
            borderColor: colors.separator,
            opacity: pressed ? 0.8 : 1,
          },
        ]}
      >
        <View style={styles.triggerContent}>
          {selected.length === 0 ? (
            <Text style={[styles.placeholder, { color: colors.textTertiary }]}>
              {placeholder}
            </Text>
          ) : (
            <View style={styles.chipsWrap}>
              {selected.map((val) => (
                <View
                  key={val}
                  style={[styles.chip, { backgroundColor: colors.card, borderColor: colors.separator }]}
                >
                  <Text
                    style={[styles.chipText, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {labelByValue.get(val) ?? val}
                  </Text>
                  <Pressable
                    onPress={() => toggle(val)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${val}`}
                  >
                    <Ionicons name="close" size={13} color={colors.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>
        <Ionicons
          name={inline && open ? "chevron-up" : "chevron-down"}
          size={16}
          color={colors.textTertiary}
        />
      </Pressable>

      {inline && open ? (
        <View
          style={[
            styles.inlinePanel,
            { backgroundColor: colors.surface, borderColor: colors.separator },
          ]}
        >
          <View style={styles.inlineHeader}>
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              {selected.length > 0 ? `${selected.length} selected` : "Select options"}
            </Text>
            <View style={styles.sheetHeaderRight}>
              {selected.length > 0 ? (
                <Pressable onPress={() => onChange([])} hitSlop={8}>
                  <Text style={[styles.clearText, { color: colors.textSecondary }]}>
                    Clear
                  </Text>
                </Pressable>
              ) : null}
              <Pressable onPress={() => setOpen(false)} hitSlop={8}>
                <Text style={[styles.doneText, { color: colors.accent }]}>
                  Done
                </Text>
              </Pressable>
            </View>
          </View>
          {renderOptionsList(styles.inlineOptionList)}
        </View>
      ) : null}

      {!inline ? (
        <Modal
          visible={open}
          transparent
          animationType="fade"
          onRequestClose={() => setOpen(false)}
        >
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
            <Pressable
              style={[
                styles.sheet,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.separator,
                  paddingBottom: Math.max(insets.bottom, spacing.lg),
                },
              ]}
              onPress={() => {}}
            >
              <View
                style={[styles.handle, { backgroundColor: colors.separator }]}
              />

              <View style={styles.sheetHeader}>
                <Text style={[styles.sheetTitle, { color: colors.text }]}>
                  {label}
                </Text>
                <View style={styles.sheetHeaderRight}>
                  {selected.length > 0 ? (
                    <Pressable onPress={() => onChange([])} hitSlop={8}>
                      <Text style={[styles.clearText, { color: colors.textSecondary }]}>
                        Clear
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable onPress={() => setOpen(false)} hitSlop={8}>
                    <Text style={[styles.doneText, { color: colors.accent }]}>
                      Done
                    </Text>
                  </Pressable>
                </View>
              </View>

              {renderOptionsList(styles.optionList)}
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  label: {
    fontWeight: "500",
  },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  triggerContent: {
    flex: 1,
  },
  placeholder: {
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    maxWidth: "100%",
  },
  inlinePanel: {
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.xs + 2,
  },
  inlineHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: spacing.xs,
  },
  inlineOptionList: {
    maxHeight: 180,
  },
  chipText: {
    fontFamily: fonts.medium,
    fontSize: 12,
    flexShrink: 1,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm + 4,
    paddingBottom: spacing.xl,
    maxHeight: "70%",
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginBottom: spacing.md,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    fontFamily: fonts.semiBold,
    fontSize: 18,
    letterSpacing: -0.3,
  },
  sheetHeaderRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  clearText: {
    fontFamily: fonts.medium,
    fontSize: 14,
  },
  doneText: {
    fontFamily: fonts.semiBold,
    fontSize: 14,
  },
  optionList: {
    maxHeight: 340,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.sm + 5,
  },
  optionLeft: {
    flex: 1,
    gap: 2,
  },
  optionLabel: {
    fontSize: 15,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    paddingVertical: spacing.lg,
    alignItems: "center",
  },
});
