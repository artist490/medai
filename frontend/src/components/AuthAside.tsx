const EXAMPLE_ENTRIES = [
  { dateTime: '2026-11-26T08:15', date: '26 ноября', time: '08:15', pressure: '124/80' },
  { dateTime: '2026-11-25T08:20', date: '25 ноября', time: '08:20', pressure: '122/79' },
  { dateTime: '2026-11-24T08:10', date: '24 ноября', time: '08:10', pressure: '126/81' },
]

export default function AuthAside() {
  return (
    <aside className="access-diary" aria-labelledby="access-diary-title">
      <div className="access-diary-heading">
        <h2 id="access-diary-title">Дневник давления</h2>
        <span className="access-diary-example" id="access-diary-example">Пример</span>
      </div>
      <table aria-labelledby="access-diary-title access-diary-example">
        <thead>
          <tr>
            <th scope="col">Дата и время</th>
            <th scope="col">Давление, мм рт. ст.</th>
          </tr>
        </thead>
        <tbody>
          {EXAMPLE_ENTRIES.map(({ dateTime, date, time, pressure }) => (
            <tr key={dateTime}>
              <td>
                <time dateTime={dateTime}>{date}, {time}</time>
              </td>
              <td>{pressure}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </aside>
  )
}
