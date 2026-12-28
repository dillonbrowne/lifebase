import { strToU8, zipSync } from 'fflate'

// A synthetic format example, never an export of a real workspace.
export function tripArchive(board: Uint8Array) {
  const tasks = `Task,Project,Due,Status
Reserve train seats,Kyoto,2027-04-05,Open
Check luggage rules,Kyoto,2027-04-06,Done
Book hotel,Kyoto,2027-04-07,Done
Choose walking route,Kyoto,2027-04-07,Open
"Pack snacks, water",Kyoto,,Open
Find station exit,Osaka,2027-04-09,Open
Book museum tickets,Osaka,2027-04-10,Open
Call hotel,Osaka,2027-04-11,Done
Print boarding pass,Osaka,2027-04-12,Open
Check return flight,Osaka,2027-04-12,Open`
  return zipSync(
    {
      'Trip tasks.csv': strToU8(tasks),
      'Kyoto.md': strToU8('Next stop: [[Osaka]].\n\n![Trip board](board.webp)'),
      'Kyoto/Platform.md': strToU8('Meet by the departure board.'),
      'Kyoto/Walk.md': strToU8('Start at the river before breakfast.'),
      'Kyoto/Hotel.md': strToU8('Leave the bags at reception.'),
      'Osaka.md': strToU8('Arrive by train from [[Kyoto]].'),
      'Osaka/Museum.md': strToU8('Check opening hours before booking.'),
      'Osaka/Return.md': strToU8('Take the airport train.'),
      'board.webp': board,
    },
    { mtime: new Date(2026, 11, 28) },
  )
}
