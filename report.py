"""Show / export the attendance report of any date and subject."""
import datetime

import db


def main():
    today = datetime.date.today().strftime("%Y-%m-%d")
    date = input(f"Date YYYY-MM-DD (Enter = today {today}): ").strip() or today
    subject = "OpenCV"

    conn = db.get_conn()
    rows = db.get_report(conn, date, subject)
    if not rows:
        print("No records for this date/subject.")
        return

    for name, d, t, subj, status in rows:
        print(f"{name:20s} {status:8s} {t}")
    present = sum(1 for r in rows if r[4] == "Present")
    print(f"\nPresent: {present} | Absent: {len(rows) - present}")

    out = f"attendance_{date}_{subject}.csv"
    db.export_csv(conn, out, date, subject)
    print(f"Exported to {out}")


if __name__ == "__main__":
    main()
