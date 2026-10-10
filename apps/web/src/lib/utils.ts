// Vue accepts nested class arrays; styling uses semantic CSS and UnoCSS, not Tailwind merging.
export function cn(...values: unknown[]) {
  return values;
}

// Reka's forwarding helper includes explicit undefined values for omitted Vue props.
// Omit them at the boundary so strict optional props retain their default semantics.
export function definedProps<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}
