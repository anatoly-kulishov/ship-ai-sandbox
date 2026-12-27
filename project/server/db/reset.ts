import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { pool } from "./pool.js";

const here = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(join(here, "schema.sql"), "utf-8");

export const SEED_TICKETS = [
  {
    subject: "Списание за подписку",
    body: "Здравствуйте, с карты списали 990 рублей за подписку, хотя я её отключал месяц назад. Проверьте, пожалуйста.",
    customer: "Анна Петрова",
  },
  {
    subject: "Курьер не привёз заказ",
    body: "Заказ должен был прийти вчера до 18:00. Трек-номер не обновлялся, поддержка не отвечает.",
    customer: "Иван Соколов",
  },
  {
    subject: "Не получается войти в личный кабинет",
    body: "После обновления приложения появляется ошибка 500 при входе. Пароль сбрасывал, не помогает.",
    customer: "Мария Орлова",
  },
  {
    subject: "Хочу купить несколько коробок",
    body: "Сколько будет стоить 20 коробок и есть ли скидка при самовывозе?",
    customer: "Олег Кузнецов",
  },
  {
    subject: "Нужен договор для бухгалтерии",
    body: "Пришлите, пожалуйста, закрывающие документы за ноябрь на почту.",
    customer: "ООО Ромашка",
  },
  {
    subject: "Непонятная ситуация",
    body: "Здравствуйте. Вчера что-то случилось, посмотрите сами. Спасибо.",
    customer: "Сергей Волков",
  },
];

async function main() {
  await pool.query("DROP TABLE IF EXISTS audit_log, proposals, tickets CASCADE");
  await pool.query(schemaSql);
  for (const ticket of SEED_TICKETS) {
    await pool.query(
      "INSERT INTO tickets (subject, body, customer) VALUES ($1, $2, $3)",
      [ticket.subject, ticket.body, ticket.customer],
    );
  }
  console.log(`db reset: ${SEED_TICKETS.length} tickets`);
  await pool.end();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
