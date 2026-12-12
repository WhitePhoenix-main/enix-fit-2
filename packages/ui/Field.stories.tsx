import type { Meta, StoryObj } from "@storybook/react-vite";
import { Field } from "./index";

const meta = {
  title: "Enix Fit/Поле",
  id: "enix-field",
  component: Field,
  parameters: {
    heading: "Поле ввода",
    guidance:
      "Подпись всегда видна. Для измерений укажите единицу в подписи. На телефоне задайте клавиатуру с дробной частью для веса и целочисленную для повторений.",
  },
  args: {
    label: "Вес, кг",
    placeholder: "62,5",
    inputMode: "decimal",
    disabled: false,
  },
  argTypes: {
    label: { name: "Подпись", control: "text" },
    placeholder: { name: "Пример", control: "text" },
    inputMode: {
      name: "Клавиатура",
      options: ["text", "numeric", "decimal"],
      control: "radio",
    },
    disabled: { name: "Недоступно", control: "boolean" },
  },
} satisfies Meta<typeof Field>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Weight: Story = { name: "Вес" };
export const Reps: Story = {
  name: "Повторения",
  args: { label: "Повторения", placeholder: "8", inputMode: "numeric" },
};
