import { useState } from 'react'
import { Plus } from 'lucide-react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import {
  Button,
  IconButton,
  Select,
  SearchPicker,
  Option,
  Input,
  Textarea,
  Form,
  FilePicker,
  MediaPicker,
  Rating,
  Checkbox,
  DatePicker,
  Menu,
  Item,
  Disclosure,
  DisclosureTitle,
  inputDialog,
  confirmAction,
} from './index'
import { PermissionMatrix, blankPolicy } from './PermissionMatrix'
import { definition } from '../contracts'
export default { title: 'Lifebase/Controls' }
export function RecipeFields() {
  const [value, set] = useState('')
  const [rating, rate] = useState<number | ''>(4)
  return (
    <div className="stack">
      <MediaPicker
        label="Photo"
        shape="landscape"
        attached={!!value}
        src={value}
        set={set}
        upload={async (file) => URL.createObjectURL(file)}
      />
      <Rating label="Rating" value={rating === '' ? undefined : rating} set={rate} />
    </div>
  )
}
export function ObjectPermissions() {
  const [value, change] = useState(blankPolicy)
  return (
    <PermissionMatrix
      value={value}
      onChange={change}
      spaces={[]}
      objects={['Notes', 'Projects', 'Tasks'].map((label) =>
        definition.parse({
          label,
          slug: label.toLowerCase(),
          singular: label.slice(0, -1),
          color: '#17674e',
          icon: 'Box',
          fields: [],
        }),
      )}
    />
  )
}
const records = Array.from({ length: 1000 }, (_, i) => ({ id: String(i), title: `Field note ${i + 1}` }))
export const PagePicker = {
  render: function Example() {
    const [value, set] = useState('')
    return (
      <SearchPicker
        items={records}
        label="Parent page"
        clearLabel="No parent"
        selected={[value]}
        onSelect={set}
      />
    )
  },
}
export const Actions = {
  render: () => (
    <div className="row wrap">
      {(['default', 'outline', 'ghost', 'destructive'] as const).map((variant) => (
        <Button variant={variant} key={variant}>
          {variant}
        </Button>
      ))}
      <Button disabled>Saving…</Button>
      <IconButton title="Add">
        <Plus />
      </IconButton>
      <Menu trigger={<Button variant="outline">Options</Button>}>
        <Item onClick={() => void inputDialog('Insert link', 'URL', 'url')}>Link</Item>
        <Item
          onClick={() =>
            void confirmAction('Delete record?', 'This record will move to trash.', 'Delete')
          }
        >
          Delete
        </Item>
      </Menu>
    </div>
  ),
}
export const RecordForm = {
  render: function Example() {
    const [status, set] = useState('Open')
    return (
      <Form className="stack max-w-sm" onSubmit={(e) => e.preventDefault()}>
        <label>
          Title
          <Input required placeholder="Task title" />
        </label>
        <Select aria-label="Status" value={status} onValueChange={set}>
          <Option>Open</Option>
          <Option>In progress</Option>
          <Option>Done</Option>
        </Select>
        <DatePicker label="Due date" time />
        <label className="row">
          <Checkbox />
          Favorite
        </label>
        <Disclosure>
          <DisclosureTitle>Details</DisclosureTitle>
          <Textarea aria-label="Notes" />
          <FilePicker multiple />
        </Disclosure>
        <Button>Save</Button>
      </Form>
    )
  },
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText('Save'))
    await expect(canvas.getByRole('alert')).toBeVisible()
    await userEvent.type(canvas.getByLabelText('Title'), 'Schedule lunch')
    await userEvent.click(canvas.getByRole('combobox'))
    // Radix portals the menu and moves focus asynchronously after positioning
    // and keyboard navigation. Enter must act on the newly focused option.
    const menu = within(canvasElement.ownerDocument.body)
    await waitFor(() => expect(menu.getByRole('option', { name: 'Open' })).toHaveFocus())
    await userEvent.keyboard('{End}')
    await waitFor(() => expect(menu.getByRole('option', { name: 'Done' })).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    await expect(await canvas.findByRole('combobox')).toHaveTextContent('Done')
    canvasElement.dataset['checked'] = 'true'
  },
}
