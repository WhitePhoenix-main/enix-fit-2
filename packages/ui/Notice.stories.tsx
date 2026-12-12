import type { Meta, StoryObj } from "@storybook/react-vite";
import { Notice } from "./index";

const meta = {
  title: "Enix Fit/Состояния",
  id: "enix-notice",
  component: Notice,
  parameters: {
    heading: "Состояния экрана",
    guidance:
      "Сообщите, что произошло и какое действие доступно. При потере связи не обещайте сохранность данных до ответа сервера. Здесь показаны демонстрационные сообщения.",
  },
  argTypes: {
    kind: {
      name: "Состояние",
      options: ["empty", "loading", "offline", "error"],
      control: "radio",
    },
    children: { name: "Сообщение", control: "text" },
  },
} satisfies Meta<typeof Notice>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  name: "Нет данных",
  args: {
    kind: "empty",
    children: "Завершите первую тренировку, чтобы увидеть статистику.",
  },
};
export const Loading: Story = {
  name: "Загрузка",
  args: { kind: "loading", children: "Загружаем результаты…" },
};
export const Offline: Story = {
  name: "Нет связи",
  args: {
    kind: "offline",
    children: "Нет связи с сервером. Изменения пока только на устройстве.",
  },
};
export const Error: Story = {
  name: "Ошибка",
  args: {
    kind: "error",
    children: "Не удалось загрузить результаты. Повторите попытку.",
  },
};
