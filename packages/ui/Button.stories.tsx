import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./index";

const meta = {
  title: "Enix Fit/Кнопка",
  id: "enix-button",
  component: Button,
  parameters: {
    heading: "Кнопка",
    guidance:
      "Основная кнопка выделяет главное действие. Для второго действия используйте контурную, для отмены — тихую. Проверьте фокус клавишей Tab.",
  },
  args: { children: "Записать подход", variant: "primary", disabled: false },
  argTypes: {
    children: { name: "Подпись", control: "text" },
    variant: {
      name: "Вид",
      options: ["primary", "outline", "quiet"],
      control: "radio",
    },
    disabled: { name: "Недоступна", control: "boolean" },
  },
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = { name: "Основная" };
export const Outline: Story = {
  name: "Контурная",
  args: { variant: "outline", children: "Добавить подход" },
};
export const Quiet: Story = {
  name: "Тихая",
  args: { variant: "quiet", children: "Отмена" },
};
export const Disabled: Story = {
  name: "Недоступная",
  args: { disabled: true },
};
