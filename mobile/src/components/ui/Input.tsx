import React from "react";
import { StyleSheet, Text, TextInput, TextInputProps, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { radius, spacing, type } from "../../theme/tokens";

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  right?: React.ReactNode;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
}

export function Input({ label, error, right, inputRef, style, ...props }: InputProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.wrapper}>
      {label ? (
        <Text style={[type.caption, styles.label, { color: colors.textSecondary }]}>
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : colors.separator,
          },
        ]}
      >
        <TextInput
          ref={inputRef}
          placeholderTextColor={colors.textTertiary}
          style={[
            type.body,
            styles.input,
            { color: colors.text },
            style,
          ]}
          {...props}
        />
        {right ? <View style={styles.rightSlot}>{right}</View> : null}
      </View>
      {error ? (
        <Text style={[type.caption, { color: colors.danger }]}>{error}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.xs + 2,
  },
  label: {
    fontWeight: "500",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: spacing.sm + 4,
  },
  rightSlot: {
    paddingRight: spacing.sm + 2,
    justifyContent: "center",
    alignItems: "center",
  },
});
