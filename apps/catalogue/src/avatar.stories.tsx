import { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from '@dqfinance/ui/avatar';
import preview from '../.storybook/preview';
import { Specimen, Specimens } from './shared/specimen';

const meta = preview.meta({ component: Avatar });

const sizes = ['sm', 'default', 'lg'] as const;
const picture = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#7a8794"/><circle cx="20" cy="15" r="7" fill="#e8eaec"/><path d="M6 40a14 14 0 0 1 28 0" fill="#e8eaec"/></svg>',
)}`;

export const Variants = meta.story({
  render: () => (
    <Specimens>
      {sizes.map((size) => (
        <Specimen key={size} name={`${size}: initials, image, badge`}>
          <Avatar size={size}>
            <AvatarFallback>DC</AvatarFallback>
          </Avatar>
          <Avatar size={size}>
            <AvatarImage src={picture} alt="" />
            <AvatarFallback>DC</AvatarFallback>
          </Avatar>
          <Avatar size={size}>
            <AvatarFallback>DC</AvatarFallback>
            <AvatarBadge />
          </Avatar>
        </Specimen>
      ))}
      <Specimen name="AvatarGroup">
        <AvatarGroup>
          <Avatar>
            <AvatarFallback>DC</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback>MR</AvatarFallback>
          </Avatar>
          <AvatarGroupCount>+3</AvatarGroupCount>
        </AvatarGroup>
      </Specimen>
    </Specimens>
  ),
});
