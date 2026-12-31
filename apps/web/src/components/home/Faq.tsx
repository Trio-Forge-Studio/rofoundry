import { useMessages, type Messages } from "@/i18n";

type QuestionKey = keyof Messages["home"]["faq"]["questions"];

const order: readonly QuestionKey[] = ["coding", "setup", "assets", "license", "storage"];

/** The questions of the FAQ in the language of `messages`, in page order. */
export const questions = (messages: Messages) =>
  order.map((key) => {
    const { question, answer } = messages.home.faq.questions[key];
    return { key, question, answer };
  });

export function Faq() {
  const messages = useMessages();
  return (
    <section className="faq" id="faq" aria-labelledby="faq-title">
      <h2 id="faq-title">{messages.home.faq.title}</h2>
      <div className="thread">
        {questions(messages).map(({ key, question, answer }, index) => (
          <details key={key} id={`faq-${key}`} open={index === 0}>
            <summary>
              <span>{question}</span>
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
