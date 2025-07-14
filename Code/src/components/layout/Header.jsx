import { useState, useEffect } from 'react'
import {
  Box,
  Flex,
  IconButton,
  Menu,
  MenuButton,
  MenuList,
  MenuItem,
  Text,
  HStack,
  useColorMode,
  useColorModeValue,
  Tooltip,
  Divider,
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverHeader,
  PopoverBody,
  PopoverArrow,
  Stack,
  Circle,
  Icon,
} from '@chakra-ui/react'
import { BellIcon, MoonIcon, SunIcon, UserIcon, Cog6ToothIcon, ArrowLeftOnRectangleIcon } from '@heroicons/react/24/outline'
import { useNavigate, Link } from 'react-router-dom'
import { authService } from '../../services/authService'
import notificationService from '../../services/notificationService'

function Header() {
  const navigate = useNavigate()
  const user = authService.getCurrentUser()
  const { colorMode, toggleColorMode } = useColorMode()
  
  const headerBg = useColorModeValue(
    'linear-gradient(135deg, #1e3a8a 0%, #3b82f6 100%)',
    'linear(to-r, purple.700, pink.500)'
  )
  const borderColor = useColorModeValue('blue.800', 'pink.600')

  const activeItemBg = useColorModeValue(
    'linear(to-r, blue.500, blue.400)',
    'linear(to-r, purple.600, pink.400)'
  )
  const hoverBg = useColorModeValue(
    'linear(to-r, blue.300, blue.200)',
    'linear(to-r, purple.500, pink.300)'
  )
  const notificationBg = useColorModeValue('whiteAlpha.900', 'gray.800')
  const unreadBg = useColorModeValue('blue.50', 'gray.700')
  const hoverBgColor = useColorModeValue('blue.100', 'gray.700')

  const menuBg = useColorModeValue('white', 'gray.800')
  const menuBorderColor = useColorModeValue('gray.200', 'gray.700')
  const menuItemBg = useColorModeValue('white', 'gray.800')
  const menuItemHoverBg = useColorModeValue('gray.50', 'gray.700')
  const menuTextColor = useColorModeValue('gray.700', 'gray.200')
  const iconBg = useColorModeValue('blue.50', 'whiteAlpha.100')
  const iconColor = useColorModeValue('blue.500', 'whiteAlpha.900')
  const markAllColor = useColorModeValue('blue.500', 'purple.500')

  const handleLogout = () => {
    authService.logout()
    navigate('/login')
  }

  const [notifications, setNotifications] = useState([])

  const fetchNotifications = async () => {
    try {
      const data = await notificationService.getNotifications();
      setNotifications(data);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const unreadCount = notifications.filter(n => !n.isRead).length

  const handleNotificationClick = async (id) => {
    try {
      await notificationService.markNotificationAsRead(id);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      const activityIds = notifications.map(n => n.id);
      await notificationService.markAllAsRead(activityIds);
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const clearNotifications = async () => {
    try {
      const activityIds = notifications.map(n => n.id);
      await notificationService.clearAll(activityIds);
      setNotifications([]);
    } catch (error) {
      console.error('Error clearing notifications:', error);
    }
  };

  return (
    <Box bgGradient={headerBg} px={4} borderBottom="4px solid" borderColor={borderColor}>
      <Flex h={16} alignItems="center" justifyContent="space-between">
        <Box>
          <Text
            fontSize={{ base: "lg", md: "2xl" }}
            fontWeight="semibold"
            color="white"
            lineHeight="1.2"
          >
            FLAME STS
          </Text>
          <Text
            fontSize={{ base: "xs", md: "sm" }}
            fontWeight="medium"
            color="whiteAlpha.800"
            mt={1}
          >
            Biometric-Based Student Monitoring
          </Text>
        </Box>
        <HStack spacing={{ base: 2, md: 4 }}>
          <Tooltip label={`Switch to ${colorMode === 'light' ? 'dark' : 'light'} mode`}>
            <IconButton
              size={{ base: 'sm', md: 'md' }}
              variant="ghost"
              icon={colorMode === 'light' ? <MoonIcon className="h-4 w-4 md:h-5 md:w-5" /> : <SunIcon className="h-4 w-4 md:h-5 md:w-5" />}
              onClick={toggleColorMode}
              aria-label="Toggle color mode"
              color="white"
              _hover={{ bgGradient: hoverBg }}
            />
          </Tooltip>

          <Box position="relative">
            <Popover>
              <PopoverTrigger>
                <Box position="relative">
                  <IconButton
                    size={{ base: 'sm', md: 'md' }}
                    variant="ghost"
                    icon={<BellIcon className="h-5 w-5 md:h-6 md:w-6" />}
                    aria-label="Notifications"
                    color="white"
                    _hover={{ bgGradient: hoverBg }}
                    onClick={fetchNotifications}
                  />
                  {unreadCount > 0 && (
                    <Circle size="5" bg="red.500" color="white" position="absolute" top={0} right={0} transform="translate(25%, -25%)" fontSize="xs" fontWeight="bold">
                      {unreadCount}
                    </Circle>
                  )}
                </Box>
              </PopoverTrigger>
              <PopoverContent w="350px" bg={notificationBg} border="1px solid" borderColor={borderColor} _focus={{ boxShadow: 'none' }}>
                <PopoverArrow />
                <PopoverHeader borderBottomWidth="1px" py={4}>
                  <Flex justify="space-between" align="center">
                    <Text fontWeight="medium">Notifications</Text>
                    <HStack spacing={2}>
                      <Text fontSize="sm" color={markAllColor} cursor="pointer" onClick={markAllAsRead} _hover={{ textDecoration: 'underline' }}>Mark all as read</Text>
                      <Text fontSize="sm" color="red.500" cursor="pointer" onClick={clearNotifications} _hover={{ textDecoration: 'underline' }}>Clear all</Text>
                    </HStack>
                  </Flex>
                </PopoverHeader>
                <PopoverBody p={0}>
                  <Stack spacing={0} maxH="400px" overflowY="auto">
                    {notifications.length === 0 ? (
                      <Box p={4} textAlign="center">
                        <Text color="gray.500">No notifications</Text>
                      </Box>
                    ) : (
                      notifications.map(notification => (
                        <Box
                          key={notification.id}
                          p={4}
                          bg={notification.isRead ? 'transparent' : unreadBg}
                          _hover={{ bg: hoverBgColor }}
                          cursor="pointer"
                          onClick={() => handleNotificationClick(notification.id)}
                          borderBottomWidth="1px"
                          borderColor="inherit"
                        >
                          <Text fontWeight="medium" fontSize="sm">{notification.title}</Text>
                          <Text fontSize="sm" color="gray.500" mt={1}>{notification.description}</Text>
                          <Text fontSize="xs" color="gray.400" mt={1}>{new Date(notification.time).toLocaleString()}</Text>
                        </Box>
                      ))
                    )}
                  </Stack>
                </PopoverBody>
              </PopoverContent>
            </Popover>
          </Box>

          <Box w="1px" h="8" bg={borderColor} opacity="0.3" display={{ base: 'none', md: 'block' }} />

          <Menu>
            <MenuButton as={Flex} bgGradient={activeItemBg} p={{ base: "1", md: "2" }} rounded="lg" align="center" cursor="pointer" _hover={{ bgGradient: hoverBg }} transition="all 0.2s">
              <Flex align="center" minW={{ base: "auto", md: "200px" }}>
                <Box w={{ base: "7", md: "8" }} h={{ base: "7", md: "8" }} rounded="lg" bgGradient={activeItemBg} display="flex" alignItems="center" justifyContent="center">
                  <Icon as={UserIcon} w={{ base: "5", md: "6" }} h={{ base: "5", md: "6" }} color="white" />
                </Box>
                <Box ml="3" flex="1" display={{ base: 'none', md: 'block' }}>
                  <Text fontSize="sm" fontWeight="medium" color="white" noOfLines={1}>{user?.username}</Text>
                  <Text fontSize="xs" color="whiteAlpha.800" noOfLines={1}>{user?.email}</Text>
                </Box>
              </Flex>
            </MenuButton>
            <MenuList bg={menuBg} borderColor={menuBorderColor} shadow="lg" py={2} overflow="hidden">
              <MenuItem bg={menuItemBg} _hover={{ bg: menuItemHoverBg }} color={menuTextColor} px={{ base: 3, md: 4 }} py={{ base: 2, md: 3 }} fontSize="sm" fontWeight="medium">
                <Link to="/profile">
                  <HStack spacing={{ base: 2, md: 3 }}>
                    <Box p={{ base: 1.5, md: 2 }} bg={iconBg} rounded="md" color={iconColor}><UserIcon className="h-4 w-4" /></Box>
                    <Text>Profile</Text>
                  </HStack>
                </Link>
              </MenuItem>

              <MenuItem bg={menuItemBg} _hover={{ bg: menuItemHoverBg }} color={menuTextColor} px={{ base: 3, md: 4 }} py={{ base: 2, md: 3 }} fontSize="sm" fontWeight="medium">
                <Link to="/settings">
                  <HStack spacing={{ base: 2, md: 3 }}>
                    <Box p={{ base: 1.5, md: 2 }} bg={iconBg} rounded="md" color={iconColor}><Cog6ToothIcon className="h-4 w-4" /></Box>
                    <Text>Settings</Text>
                  </HStack>
                </Link>
              </MenuItem>

              <Box px={3} py={2}><Divider borderColor={menuBorderColor} /></Box>

              <MenuItem bg={menuItemBg} _hover={{ bg: useColorModeValue('red.50','red.900'), color:'red.500' }} color={menuTextColor} px={{ base:3,md:4}} py={{ base:2,md:3}} fontSize="sm" fontWeight="medium" onClick={handleLogout}>
                <HStack spacing={{ base:2,md:3}}>
                  <Box p={{ base:1.5,md:2}} bg={useColorModeValue('red.50','whiteAlpha.100')} rounded="md" color={useColorModeValue('red.500','red.300')}><ArrowLeftOnRectangleIcon className="h-4 w-4" /></Box>
                  <Text>Sign out</Text>
                </HStack>
              </MenuItem>
            </MenuList>
          </Menu>
        </HStack>
      </Flex>
    </Box>
  )
}

export default Header
