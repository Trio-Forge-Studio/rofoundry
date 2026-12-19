import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useMessages, type Messages } from "@/i18n";

type QuestionKey = keyof Messages["home"]["faq"]["questions"];

// The order of the questions, and the anchor of those that pages link to.
const ORDER: Array<{ key: QuestionKey; id?: string }> = [
  { key: "coding" },
  { key: "setup", id: "setup" },
  { key: "assets" },
  { key: "license" },
  { key: "storage" },
];

/** The questions of the FAQ in the language of `messages`, in page order. */
export const questions = (messages: Messages) =>
  ORDER.map(({ key, id }) => {
    const { question, answer } = messages.home.faq.questions[key];
    return { key, id, question, answer };
  });

export function Faq() {
  const messages = useMessages();
  return (
    <section
      id="faq"
      className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.25fr)] gap-[6vw] border-t px-(--edge) py-[clamp(4rem,8vw,9rem)] narrow:grid-cols-[minmax(0,1fr)] narrow:gap-6"
    >
      <h2 className="text-[length:clamp(2.4rem,4vw,4rem)]">{messages.home.faq.title}</h2>
      {/* Closed answers stay in the page, so find in page and a link to #setup open them. */}
      <Accordion multiple hiddenUntilFound>
        {questions(messages).map(({ key, question, answer, id }) => (
          <AccordionItem key={key}>
            <AccordionTrigger>{question}</AccordionTrigger>
            <AccordionContent>
              <p id={id} className="max-w-[35em] scroll-mt-24">
                {answer}
              </p>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
