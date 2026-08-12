// 모노스페이스 시스템/판정 로그 라인. 숫자(주사위 눈, 판정치 등)는 금색으로 강조한다.
// 예: "> 판정 d32 → 27 ★성공★"
const NUMBER_PATTERN = /(\d+)/g;

interface LogLineProps {
  text: string;
}

export default function LogLine({ text }: LogLineProps) {
  const parts = text.split(NUMBER_PATTERN);

  return (
    <p className="log-line">
      {parts.map((part, i) =>
        /^\d+$/.test(part) ? (
          <span key={i} className="log-line-num">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}
