import {createTheme} from '@mui/material/styles';



export const theme = createTheme({
    palette: {
        primary: { main: '#2563EB' },
        background: { default: '#F9FAFB' },
    },
    shapes: {
             borderRadius: 12,
        },
    typography: {
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, Noto Sans, sans-serif, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji',

        h4:{
            fontSize: '1.5rem',
            fontWeight: 600,
            marginBottom: '1rem',
        },

        h6: {
            fontSize: '1.25rem',
            fontWeight: 500,
            marginBottom: '0.75rem',
        },

        body1: {
            fontSize: '1rem',
            fontWeight: 400,
            lineHeight: 1.5,
        },
    },
    components: {
        MuiButton: {
        
            defaultProps: {
                    disabledElevation: true,
                },
            styleOverrides: {
                root: {
                    textTransform: 'none',
                    fontWeight: 700,

                },
            },
        },
    }
});