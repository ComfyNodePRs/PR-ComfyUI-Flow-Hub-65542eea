import '@testing-library/jest-dom'

global.window.app = {
  graph: { _nodes: [] },
  api: {
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  },
  canvas: {
    centerOnNode: jest.fn(),
  },
}
