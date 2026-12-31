const React = require('react');

// Mock motion components to render without animations in tests
const motion = {
  div: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('div', { ref, ...rest });
  }),
  span: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('span', { ref, ...rest });
  }),
  button: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('button', { ref, ...rest });
  }),
  p: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('p', { ref, ...rest });
  }),
  h1: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('h1', { ref, ...rest });
  }),
  h2: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('h2', { ref, ...rest });
  }),
  h3: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('h3', { ref, ...rest });
  }),
  ul: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('ul', { ref, ...rest });
  }),
  li: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('li', { ref, ...rest });
  }),
  img: React.forwardRef((props, ref) => {
    const { animate, initial, exit, transition, variants, ...rest } = props;
    return React.createElement('img', { ref, ...rest });
  }),
};

// Mock AnimatePresence to just render children
const AnimatePresence = ({ children }) => children;

// Mock animation hooks
const useAnimation = () => ({
  start: jest.fn(),
  set: jest.fn(),
  stop: jest.fn(),
});

const useMotionValue = (initial = 0) => ({
  current: initial,
  get: jest.fn(() => initial),
  set: jest.fn(),
  on: jest.fn(),
  destroy: jest.fn(),
});

const useTransform = () => ({
  current: 0,
  get: jest.fn(() => 0),
  set: jest.fn(),
});

const useViewportScroll = () => ({
  scrollX: { current: 0 },
  scrollY: { current: 0 },
});

const useScroll = () => ({
  scrollX: { current: 0 },
  scrollY: { current: 0 },
});

const useSpring = () => ({
  current: 0,
});

const useInView = () => ({
  ref: React.useRef(null),
  inView: true,
});

const usePresence = () => [true, null];

const useWillChange = () => null;

const useMotionTemplate = () => '';

const useMotionValueEvent = jest.fn();

const useReducedMotion = () => false;

const useTime = () => 0;

const useVelocity = () => 0;

const useElementScroll = () => ({
  scrollX: { current: 0 },
  scrollY: { current: 0 },
});

const useInstantLayoutAnimation = jest.fn();

const useIsPresent = () => true;

const useMotionContext = () => ({});

const useAnimationControls = () => ({
  start: jest.fn(),
  set: jest.fn(),
  stop: jest.fn(),
});

const useAnimationFrame = jest.fn();

module.exports = {
  motion,
  AnimatePresence,
  useAnimation,
  useMotionValue,
  useTransform,
  useViewportScroll,
  useScroll,
  useSpring,
  useInView,
  usePresence,
  useWillChange,
  useMotionTemplate,
  useMotionValueEvent,
  useReducedMotion,
  useTime,
  useVelocity,
  useElementScroll,
  useInstantLayoutAnimation,
  useIsPresent,
  useMotionContext,
  useAnimationControls,
  useAnimationFrame,
};
