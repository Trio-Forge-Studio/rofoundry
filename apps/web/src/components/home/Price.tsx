import { useGame, View } from "@/components/home/context";
import { useLocalePath } from "@/i18n";

export function Price() {
  const { price, text } = useGame();
  const path = useLocalePath();
  const t = text.price;
  return (
    <section className="price" id="license" data-stage aria-labelledby="license-title">
      <View name="price" label={t.picture(price)} />
      <h2 id="license-title">{t.title}</h2>
      <div className="deal">
        <div className="deal-buy">
          <p>
            <b>{price}</b> {t.once}
          </p>
          <a className="key key-pink key-big" href={path("/account")}>
            {t.buy}
          </a>
        </div>
        <ul>
          {t.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <p className="need">
          <b>{t.needTitle}</b> {t.need}
        </p>
      </div>
    </section>
  );
}
